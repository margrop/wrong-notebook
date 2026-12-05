/**
 * 文字多题的本地分题规则（确定性，不调用 AI），浏览器实时提示与服务端建批次共用。
 *
 * - 顶层题号：`1．` `1.` `1、` `1)` `第1题` `例1` `Q1` `Question 1`。同一份文字取「同一种写法、编号连续递增」的最长序列，
 *   不同写法（如 `1)` 小问）、选项 `A．`、小问 `（1）` `①` 都留在所属题内，避免把一道大题拆散。
 * - 只有汉字序号（`一、` `二、`）而没有阿拉伯题号时，汉字序号作为题号；否则作为大题分组标题。
 * - 首题之前：姓名/班级/日期栏、标题、「共 N 道」等说明列入忽略内容（可在预览中恢复）；阅读材料作为公共材料。
 * - 题与题之间的空行去掉，题内保留原文（分数、符号、公式原样），只去掉行首缩进。
 * - 找不到两道以上的编号题时不猜测，交给用户选择「作为一道题」或「用 AI 分题」。
 */

import { fillAnswersFromSegmentedTail, fillAnswersFromTail } from "./answer-tail";
import { extractMarkedFields } from "./fields";
import {
    collectSegments,
    isGroupHeadingLine,
    isSectionLine,
    isShortSectionHeading,
    joinLines,
    longestChain,
    matchQuestionNumber,
    normalizeLines,
    SECTION_PATTERN,
    stripQuestionNumber,
} from "./numbering";
import type { Candidate, NumberFamily, NumberMatch, NumberedSegment } from "./numbering";
import {
    MAX_CLIENT_SPLIT_QUESTIONS,
    MAX_CLIENT_SPLIT_TEXT_LENGTH,
    MAX_SPLIT_QUESTIONS,
    MAX_SPLIT_TEXT_LENGTH,
} from "./text-types";
import type { SplitTextQuestion, TextSplitOptions, TextSplitResult } from "./text-types";

const NOISE_PATTERN = /(姓名|班级|学号|日期|得分|分数|评分|考号|座位号|家长签字|用时|Name\s*[:：_]|Class\s*[:：_]|Date\s*[:：_]|Score\s*[:：_])|_{3,}|共\s*\d+\s*(道|题|小题)|做完|答案(见|在)|最后一页|满分\s*\d+\s*分/i;
const MATERIAL_PATTERN = /(阅读|材料|短文|文章|选文|诗歌|古诗|文言文|下[面列]的?(表格|图表|统计|信息)|根据.{0,20}(回答|完成)|passage|read the|according to the)/i;
const ANSWER_HEADING = /^(参考答案|答案与解析|答案|Answers?|Answer Key)\s*[:：]?$/i;
/** 「完成 1～3 题」「回答第 6-8 题」「Questions 1-3」 */
const RANGE_PATTERN = /(\d{1,3})\s*[~～\-—–至到]\s*(\d{1,3})\s*(?:小?题|questions?)/i;
/** 引出小问的题干，如「完成下列小题：」「回答下列问题：」 */
const SUB_QUESTION_STEM = /(小问|小题|下列问题|以下问题|下列各题|下面各题|完成下列|回答下列|回答以下|following questions|answer the following)/i;

/** 首题之前或题组前的一段文字是否是公共材料 */
function isMaterial(paragraph: string): boolean {
    if (NOISE_PATTERN.test(paragraph) && paragraph.length < 80) return false;
    if (MATERIAL_PATTERN.test(paragraph)) return true;
    // 较长、成句的段落（如没有提示语的阅读短文）按材料保留，避免丢失
    return paragraph.length >= 80 && /[。！？.!?；;]/.test(paragraph);
}

/** 按空行把若干行分成段落 */
function paragraphs(lines: string[]): string[] {
    const result: string[] = [];
    let current: string[] = [];
    for (const line of lines) {
        if (line) current.push(line);
        else if (current.length) {
            result.push(current.join('\n'));
            current = [];
        }
    }
    if (current.length) result.push(current.join('\n'));
    return result;
}

/** 把一段文字中的材料范围解析为题号集合；没有写范围时返回 null（作用到本组结束） */
function materialRange(material: string): { from: number; to: number } | null {
    const match = material.match(RANGE_PATTERN);
    if (!match) return null;
    const from = Number(match[1]);
    const to = Number(match[2]);
    return from <= to ? { from, to } : null;
}

/** 本地规则分题 */
export function splitQuestionText(raw: string, options: TextSplitOptions = {}): TextSplitResult {
    const maxLength = options.maxLength === undefined
        ? MAX_SPLIT_TEXT_LENGTH
        : Math.min(Math.max(options.maxLength, 1000), MAX_CLIENT_SPLIT_TEXT_LENGTH);
    const maxQuestions = options.maxQuestions === undefined
        ? MAX_SPLIT_QUESTIONS
        : Math.min(Math.max(options.maxQuestions, 2), MAX_CLIENT_SPLIT_QUESTIONS);
    const tooLong = raw.length > maxLength;
    const lines = normalizeLines(raw.slice(0, maxLength));
    const matches = lines.map((line) => (line ? matchQuestionNumber(line) : null));

    // 答案页之后的内容不参与分题
    let end = lines.length;
    for (let index = 0; index < lines.length; index++) {
        if (ANSWER_HEADING.test(lines[index])) {
            end = index;
            break;
        }
    }

    const arabic: Candidate[] = [];
    const chinese: Candidate[] = [];
    for (let index = 0; index < end; index++) {
        const match = matches[index];
        if (!match) continue;
        (match.family === 'cn' ? chinese : arabic).push({ ...match, line: index });
    }
    const sectionCandidates = new Set<number>();
    for (let index = 0; index < end; index++) {
        if (isGroupHeadingLine(lines[index]) || SECTION_PATTERN.test(lines[index]) || matches[index]?.family === 'cn' || isShortSectionHeading(lines[index], lines.slice(index + 1, index + 5))) sectionCandidates.add(index);
    }
    // 多段编号链：段内同写法连续递增，段间由分组标题分隔且题号重新从 1 开始
    let segments: NumberedSegment[] = [];
    const initialChain = longestChain(arabic, sectionCandidates);
    if (initialChain.length < 2) {
        const cnChain = longestChain(chinese, new Set());
        if (cnChain.length >= 2) {
            segments = [{ chain: cnChain, sectionHeading: null }];
        }
    } else {
        segments = collectSegments(initialChain, lines, matches, sectionCandidates);
    }
    const chain = segments.length ? segments.flatMap((segment) => segment.chain) : initialChain;

    const whole = joinLines(lines.slice(0, end));
    const ignoredTail = end < lines.length ? paragraphs(lines.slice(end)) : [];
    /** 单题时取题干首行的题号作为 label，便于答案区条目按题号回填 */
    const singleLabel = (() => {
        const match = matchQuestionNumber(lines[chain[0]?.line ?? 0] ?? '');
        return match ? match.label : null;
    })();
    const single = (ambiguous: boolean): TextSplitResult => ({
        questions: whole ? [{ label: singleLabel, text: whole, material: null, section: null, lineRange: { from: 0, to: end } }] : [],
        ignored: ignoredTail, detected: false, ambiguous, candidateCount: ambiguous ? chain.length : whole ? 1 : 0, overflow: 0, tooLong,
    });
    if (chain.length < 2) {
        if (!whole) return single(false);
        // 单题时也识别行首标记（如整份答案粘进来作为一道题）
        const marked = extractMarkedFields(whole.split('\n'));
        const result = single(false);
        if (result.questions.length > 0 && Object.keys(marked.fields).length > 0) {
            result.questions[0] = { ...result.questions[0], text: stripQuestionNumber(marked.text), ...marked.fields };
        }
        // 单题时也尝试把答案区按题号回填（如「1. 2.5」「1-5：BCA」）
        if (result.questions.length > 0 && ignoredTail.length) {
            const [remaining, matchedAny] = fillAnswersFromTail(ignoredTail, result.questions);
            result.ignored = remaining;
            if (!matchedAny) result.ignored = ignoredTail;
        }
        return result;
    }

    const chainFamily = chain[0].family;
    if (!options.forceNumbered && looksLikeSubQuestions(lines, chain[0].line, chainFamily, matches)) {
        const ambiguousResult = single(true);
        if (ambiguousResult.questions.length > 0 && whole) {
            const marked = extractMarkedFields(whole.split('\n'));
            if (Object.keys(marked.fields).length > 0) {
                ambiguousResult.questions[0] = { ...ambiguousResult.questions[0], text: stripQuestionNumber(marked.text), ...marked.fields };
            }
        }
        return ambiguousResult;
    }
    const chainLines = new Set(chain.map((candidate) => candidate.line));
    const ignored: string[] = [];
    const questions: SplitTextQuestion[] = [];
    /** 当前分组的标题与尚待分配的材料 */
    let section: string | null = null;
    let pendingMaterials: Array<{ text: string; range: { from: number; to: number } | null }> = [];
    let materialsForSection: Array<{ text: string; range: { from: number; to: number } | null }> = [];

    /** 处理题目之间（或首题之前）的非题目内容 */
    const takeInterlude = (block: string[], beforeFirst: boolean) => {
        for (const paragraph of paragraphs(block)) {
            if (isMaterial(paragraph)) pendingMaterials.push({ text: paragraph, range: materialRange(paragraph) });
            else if (beforeFirst) ignored.push(paragraph);
            else if (section && !questions.some((question) => question.section === section)) section = `${section}\n${paragraph}`;
            else ignored.push(paragraph);
        }
    };

    const firstLine = chain[0].line;
    // 首题之前：分组标题、材料、标题/姓名栏
    const preamble: string[] = [];
    for (let index = 0; index < firstLine; index++) {
        if (lines[index] && (isSectionLine(lines[index], matches[index], chainFamily) || isGroupHeadingLine(lines[index]) || isShortSectionHeading(lines[index], lines.slice(index + 1, index + 5)))) {
            takeInterlude(preamble.splice(0), true);
            section = lines[index];
            materialsForSection = [];
        } else {
            preamble.push(lines[index]);
        }
    }
    takeInterlude(preamble, true);

    // 多段时各段的题号会重复，按题号回填会混淆；若答案区也按段分组则按段匹配，否则不回填
    const isMultiSegment = segments.length > 1;
    const segmentForPosition = (position: number): number => {
        if (!isMultiSegment) return -1;
        let count = 0;
        for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
            count += segments[segmentIndex].chain.length;
            if (position < count) return segmentIndex;
        }
        return segments.length - 1;
    };

    for (let position = 0; position < chain.length; position++) {
        const start = chain[position].line;
        const stop = position + 1 < chain.length ? chain[position + 1].line : end;
        // 新的一段开始时重置分组与材料
        const segmentIndex = segmentForPosition(position);
        if (isMultiSegment && segmentIndex >= 0) {
            const segmentHeading = segments[segmentIndex].sectionHeading;
            if (segmentHeading !== null) {
                section = segmentHeading;
                materialsForSection = [];
            }
        }
        // 新的材料从这一题起生效
        if (pendingMaterials.length) {
            materialsForSection = [...materialsForSection.filter((material) => material.range), ...pendingMaterials];
            pendingMaterials = [];
        }
        // 题目内部若出现分组标题，标题及其后的说明属于下一组
        let bodyEnd = stop;
        let nextSection: string | null = null;
        for (let index = start + 1; index < stop; index++) {
            if (lines[index] && !chainLines.has(index) && (isSectionLine(lines[index], matches[index], chainFamily) || isGroupHeadingLine(lines[index]))) {
                bodyEnd = index;
                nextSection = lines[index];
                break;
            }
        }
        const body = lines.slice(start, bodyEnd);
        // 题目末尾、与正文隔着空行、以材料提示语开头的段落属于后面的题组
        const bodyParagraphs = paragraphs(body);
        const trailing: string[] = [];
        while (bodyParagraphs.length > 1 && MATERIAL_PATTERN.test(bodyParagraphs[bodyParagraphs.length - 1].slice(0, 30))) {
            trailing.unshift(bodyParagraphs.pop()!);
        }
        const text = trailing.length ? bodyParagraphs.join('\n') : joinLines(body);
        const value = chain[position].value;
        const applicable = materialsForSection.filter((material) => !material.range || (value >= material.range.from && value <= material.range.to));
        const marked = extractMarkedFields(stripQuestionNumber(text).split('\n'));
        questions.push({
            label: chain[position].label,
            text: marked.text,
            material: applicable.length ? applicable.map((material) => material.text).join('\n\n') : null,
            section,
            lineRange: { from: start, to: stop },
            ...marked.fields,
        });
        for (const paragraph of trailing) pendingMaterials.push({ text: paragraph, range: materialRange(paragraph) });
        if (nextSection !== null) {
            section = nextSection;
            materialsForSection = [];
            takeInterlude(lines.slice(bodyEnd + 1, stop), false);
        }
    }
    // 答案区回填：单段时按题号匹配；多段时若答案区也按段分组（同样的分组标题后跟题号）则按段匹配，否则不回填并保留在 ignored
    let remainingIgnoredTail: string[];
    if (isMultiSegment && ignoredTail.length) {
        const sectionHeadings = segments.map((segment) => segment.sectionHeading).filter((heading): heading is string => heading !== null);
        const tailText = ignoredTail.join('\n');
        const tailHasGrouping = sectionHeadings.some((heading) => tailText.includes(heading));
        if (tailHasGrouping) {
            // 答案区也按段分组：把 tail 按分组标题切段，每段内按题号匹配到对应 segment 的题
            remainingIgnoredTail = fillAnswersFromSegmentedTail(ignoredTail, segments, questions);
        } else {
            // 答案区未按段分组：为避免题号重复混淆，不回填，全部保留在 ignored
            remainingIgnoredTail = ignoredTail;
        }
    } else {
        remainingIgnoredTail = fillAnswersFromTail(ignoredTail, questions)[0];
    }

    // 超出上限的题不静默丢弃：原文列入未计入内容，并给出数量
    const overflow = questions.slice(maxQuestions);
    return {
        questions: questions.slice(0, maxQuestions),
        ignored: [...ignored, ...remainingIgnoredTail, ...overflow.map((question) => composeQuestionInput(question))],
        detected: true,
        ambiguous: false,
        candidateCount: questions.length,
        overflow: overflow.length,
        tooLong,
    };
}

/**
 * 编号前紧挨着一段题干时，编号很可能是这道题的小问：
 * - 题干后跟 1) 2) 这类括号编号（常见的小问写法）；
 * - 题干以冒号结尾并写明「完成下列小题」「回答下列问题」等。
 * 标题、姓名栏等说明不算题干；写明「完成 1～3 题」的阅读材料属于多道独立的题。
 */
function looksLikeSubQuestions(lines: string[], firstLine: number, family: NumberFamily, matches: Array<NumberMatch | null>): boolean {
    let stem: string | null = null;
    for (let index = firstLine - 1; index >= 0; index--) {
        if (!lines[index]) continue;
        stem = isSectionLine(lines[index], matches[index], family) ? null : lines[index];
        break;
    }
    if (!stem || NOISE_PATTERN.test(stem) || RANGE_PATTERN.test(stem)) return false;
    // 短标题（如「练习」）不算题干
    if (family === 'paren') return stem.length >= 15 || /[。？！?!：:，,；;]$/.test(stem);
    return /[：:]$/.test(stem) && SUB_QUESTION_STEM.test(stem);
}

/**
 * 题目送去解析的完整文字：公共材料在前，题干在后；自带答案/解析/错答时附在末尾供 AI 参考。
 * 小节标题固定为中文（「参考答案：」「参考解析：」「学生作答：」），AI 能理解，不做翻译。
 */
export function composeQuestionInput(question: Pick<SplitTextQuestion, 'text' | 'material' | 'answer' | 'analysis' | 'wrongAnswer'>): string {
    const text = question.text.trim();
    const material = question.material?.trim();
    const base = material ? `${material}\n\n${text}` : text;
    const sections: string[] = [];
    if (question.answer?.trim()) sections.push(`参考答案：${question.answer.trim()}`);
    if (question.analysis?.trim()) sections.push(`参考解析：${question.analysis.trim()}`);
    if (question.wrongAnswer?.trim()) sections.push(`学生作答：${question.wrongAnswer.trim()}`);
    if (!sections.length) return base;
    return `${base}\n\n${sections.join('\n\n')}`;
}

export { compactLines, joinLines, matchQuestionNumber, normalizeLines, stripDottedQuestionNumber, stripQuestionNumber } from "./numbering";
export {
    MAX_CLIENT_SPLIT_QUESTIONS,
    MAX_CLIENT_SPLIT_TEXT_LENGTH,
    MAX_SPLIT_QUESTIONS,
    MAX_SPLIT_TEXT_LENGTH,
} from "./text-types";
export type { SplitTextQuestion, TextSplitResult, TextSplitOptions } from "./text-types";
