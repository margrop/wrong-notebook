/**
 * 答案区解析与按题号回填：识别区间写法、一行多题与单条答案，把答案区段落填入对应题目的答案/解析。
 * 供文字分题主流程复用；不依赖主入口 text.ts。
 */

import type { NumberedSegment } from "./numbering";
import type { SplitTextQuestion } from "./text-types";

/**
 * 答案区也按段分组时，把答案区条目按段匹配到对应题目。
 * 返回未匹配的段落。
 */
export function fillAnswersFromSegmentedTail(
    ignoredTail: string[],
    segments: NumberedSegment[],
    questions: SplitTextQuestion[],
): string[] {
    const remaining: string[] = [];
    // 按段首题号在 questions 中的位置切分 questions
    let questionOffset = 0;
    const segmentQuestions: SplitTextQuestion[][] = segments.map((segment) => {
        const segmentQuestionsSlice = questions.slice(questionOffset, questionOffset + segment.chain.length);
        questionOffset += segment.chain.length;
        return segmentQuestionsSlice;
    });
    // 扫描 tail，按分组标题切段
    let currentSegmentIndex = -1;
    for (const paragraph of ignoredTail) {
        const paragraphLines = paragraph.split('\n');
        const unmatchedLines: string[] = [];
        let paragraphMatched = false;
        for (const line of paragraphLines) {
            const trimmed = line.trim();
            if (!trimmed) {
                unmatchedLines.push(line);
                continue;
            }
            // 检查是否是分组标题行
            const headingIndex = segments.findIndex((segment) => segment.sectionHeading && trimmed.includes(segment.sectionHeading));
            if (headingIndex >= 0) {
                currentSegmentIndex = headingIndex;
                continue;
            }
            const entries = parseAnswerLine(trimmed);
            if (!entries) {
                unmatchedLines.push(line);
                continue;
            }
            // 单段或找不到对应段时，尝试所有题
            const targetQuestions = currentSegmentIndex >= 0 ? segmentQuestions[currentSegmentIndex] : questions;
            let lineMatched = false;
            for (const entry of entries) {
                const target = targetQuestions.find((question) => question.label === entry.label);
                if (!target) {
                    unmatchedLines.push(line);
                    break;
                }
                lineMatched = true;
                paragraphMatched = true;
                const parsed = parseAnswerEntryContent(entry.text);
                if (parsed.answer && !target.answer) target.answer = parsed.answer;
                if (parsed.analysis) {
                    target.analysis = target.analysis ? `${target.analysis}\n${parsed.analysis}` : parsed.analysis;
                }
            }
            if (!lineMatched && !unmatchedLines.includes(line)) {
                unmatchedLines.push(line);
            }
        }
        if (!paragraphMatched) remaining.push(paragraph);
        else if (unmatchedLines.length) remaining.push(unmatchedLines.join('\n'));
    }
    return remaining;
}

/** 答案区条目：识别「1. B」「2．答案：12 解析：……」这类按题号列答案的写法（小数如「1. 2.5」的答案也接受） */
const ANSWER_ENTRY_PATTERN = /^(\d{1,3})\s*[.．、，,)]\s*(\S[\s\S]*)$/;
/** 一行多题片段里答案的最大长度；超过视为该段不是「短答案」，整行回退到单条解析 */
const MULTI_ENTRY_ANSWER_MAX_LENGTH = 30;

/** 区间写法：「1～5 BCADB」「1-5：BCADB」「1—5.BCADB」（连字符放字符类末尾避免被当作范围） */
const ANSWER_RANGE_PATTERN = /^(\d{1,3})\s*[~～—–-]\s*(\d{1,3})\s*[:：.．、]?\s*([A-Za-z]+)$/;

/** 把区间写法拆成多条（字母个数等于区间长度才逐题分配，否则返回 null） */
function parseAnswerRangeLine(line: string): Array<{ label: string; text: string }> | null {
    const match = line.trim().match(ANSWER_RANGE_PATTERN);
    if (!match) return null;
    const from = Number(match[1]);
    const to = Number(match[2]);
    const letters = match[3];
    if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0 || to <= from || to - from + 1 > 60) return null;
    const width = to - from + 1;
    // 字母个数必须与区间长度一致，否则不按区间处理（保留在 ignored，由用户人工处理）
    if (letters.length !== width) return null;
    return Array.from({ length: width }, (_, index) => ({
        label: String(from + index),
        text: letters[index],
    }));
}

/**
 * 一行内多个「题号 + 短答案」片段：「1.B 2.C 3.A」「1．B　2．C」「1、A；2、D」。
 * 要求同一行 ≥2 个片段、每段答案 ≤30 字、不含完整句子标点；
 * 题号按递增顺序排列，但允许中间缺号（缺号的片段返回 null label，由调用方决定是否保留）。
 */
function parseMultiEntryLine(line: string): Array<{ label: string | null; text: string }> | null {
    const trimmed = line.trim();
    // 用「题号+分隔符」作锚点切分；分隔符集不含空格，空格留给答案内部
    const fragmentPattern = /(\d{1,3})\s*[.．、，,；;]\s*/g;
    const anchors: Array<{ index: number; label: string; afterIndex: number }> = [];
    for (const match of trimmed.matchAll(fragmentPattern)) {
        const index = match.index ?? 0;
        // 小数（如 2.5）不当题号：分隔符后紧跟数字时跳过
        const afterSeparator = trimmed[index + match[0].length];
        if (afterSeparator && /\d/.test(afterSeparator)) continue;
        anchors.push({ index, label: match[1], afterIndex: index + match[0].length });
    }
    if (anchors.length < 2) return null;
    // 题号必须严格递增
    for (let i = 1; i < anchors.length; i++) {
        if (Number(anchors[i].label) <= Number(anchors[i - 1].label)) return null;
    }
    const fragments: Array<{ label: string | null; text: string }> = [];
    for (let i = 0; i < anchors.length; i++) {
        const start = anchors[i].afterIndex;
        const end = i + 1 < anchors.length ? anchors[i + 1].index : trimmed.length;
        // 片段末尾可能残留「；;」等分隔符（如「1、A；2、D」中「A；」的「；」）
        const text = trimmed.slice(start, end).trim().replace(/[；;]+$/, '').trim();
        // 片段之间应仅靠空白或题号分隔；若包含完整句子标点则不像「一行多题」
        if (!text || text.length > MULTI_ENTRY_ANSWER_MAX_LENGTH) return null;
        if (/[。！？!?]/.test(text)) return null;
        fragments.push({ label: anchors[i].label, text });
    }
    return fragments;
}

/**
 * 解析答案区的一行：优先区间写法，其次一行多题，最后单条。
 * 返回 null 表示该行不是按题号的条目。
 */
function parseAnswerLine(line: string): Array<{ label: string; text: string }> | null {
    const trimmed = line.trim();
    if (!trimmed) return null;
    const range = parseAnswerRangeLine(trimmed);
    if (range) return range;
    const multi = parseMultiEntryLine(trimmed);
    if (multi) return multi.map((entry) => ({ label: entry.label ?? '', text: entry.text })).filter((entry) => entry.label);
    const match = trimmed.match(ANSWER_ENTRY_PATTERN);
    if (!match) return null;
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0) return null;
    return [{ label: match[1], text: match[2].trim() }];
}

/** 解析答案区条目的内容，识别其中的解析标记（如「答案：12 解析：因为…」） */
function parseAnswerEntryContent(text: string): { answer: string; analysis?: string } {
    const analysisMatch = text.match(/^(.*?)(?:【?\s*(?:解析|分析|详解|解答|点评)\s*】?\s*[:：])([\s\S]*)$/);
    if (analysisMatch) {
        const answer = analysisMatch[1].replace(/^(?:【?\s*(?:参考答案|答案)\s*】?\s*[:：])\s*/, '').trim();
        const analysis = analysisMatch[2].trim();
        return analysis ? { answer, analysis } : { answer: text.trim() };
    }
    const answer = text.replace(/^(?:【?\s*(?:参考答案|答案)\s*】?\s*[:：])\s*/, '').trim();
    return { answer: answer || text.trim() };
}

/**
 * 把答案区的段落按题号回填到对应题目：能匹配上的条目不再放入 ignored，匹配不上的留在 ignored。
 * 返回 [剩余 ignored 段落, 是否有任何条目被匹配]。
 */
export function fillAnswersFromTail(ignoredTail: string[], questions: SplitTextQuestion[]): [string[], boolean] {
    const remaining: string[] = [];
    let matchedAny = false;
    for (const paragraph of ignoredTail) {
        const paragraphMatched = { value: false };
        const unmatchedLines: string[] = [];
        for (const line of paragraph.split('\n')) {
            const entries = line.trim() ? parseAnswerLine(line) : null;
            if (!entries) {
                if (line.trim()) unmatchedLines.push(line);
                continue;
            }
            let lineMatched = false;
            for (const entry of entries) {
                const target = questions.find((question) => question.label === entry.label);
                if (!target) {
                    unmatchedLines.push(line);
                    break;
                }
                lineMatched = true;
                paragraphMatched.value = true;
                const parsed = parseAnswerEntryContent(entry.text);
                if (parsed.answer && !target.answer) target.answer = parsed.answer;
                if (parsed.analysis) {
                    target.analysis = target.analysis ? `${target.analysis}\n${parsed.analysis}` : parsed.analysis;
                }
            }
            if (!lineMatched && !unmatchedLines.includes(line) && line.trim()) {
                // 整行没有任何条目匹配上时保留（此前 unmatchedLines 可能已含该行，避免重复）
                if (!unmatchedLines.includes(line)) unmatchedLines.push(line);
            }
        }
        matchedAny = matchedAny || paragraphMatched.value;
        // 段落里没有任何条目匹配上题目时，原样保留；有匹配时未匹配的零散行保留
        if (!paragraphMatched.value) remaining.push(paragraph);
        else if (unmatchedLines.length) remaining.push(unmatchedLines.join('\n'));
    }
    return [remaining, matchedAny];
}
