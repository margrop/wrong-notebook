/**
 * 题号识别与编号链：行首题号匹配、去题号、行规范化，以及分组标题与「同写法连续递增」链的切分。
 * 供文字分题主流程复用；不依赖主入口 text.ts。
 */

const LEADING_SPACE = /^[\s　 ]+/;
const CHINESE_DIGITS = '一二三四五六七八九十';

export type NumberFamily = 'dot' | 'comma' | 'paren' | 'colon' | 'ti' | 'example' | 'q' | 'cn';

export interface NumberMatch {
    value: number;
    family: NumberFamily;
    /** 题号本身（含分隔符）的长度，用于从正文中去掉 */
    prefixLength: number;
    label: string;
}

function chineseToNumber(text: string): number {
    if (/^\d+$/.test(text)) return Number(text);
    if (text === '十') return 10;
    const tenIndex = text.indexOf('十');
    if (tenIndex === -1) return CHINESE_DIGITS.indexOf(text) + 1;
    const tens = tenIndex === 0 ? 1 : CHINESE_DIGITS.indexOf(text[0]) + 1;
    const ones = tenIndex === text.length - 1 ? 0 : CHINESE_DIGITS.indexOf(text[tenIndex + 1]) + 1;
    return tens * 10 + ones;
}

/**
 * 行首题型前缀标记，如「（选做）」「（多选）」「（答选）」；右括号可有可无（如「（多选6．」）。
 * 前缀不是题号本身，但要计入 prefixLength，便于 stripQuestionNumber 一并去掉。
 */
const QUESTION_PREFIX_MARKER = /^（\s*(?:选做|多选|答选|单选|不定项|判断|填空|解答|计算|简答|综合|作图|实验|探究|阅读|听力|作文|操作)\s*(?:）)?\s*/;

const NUMBER_PATTERNS: Array<{ family: NumberFamily; pattern: RegExp }> = [
    // 1. 1．（不把半角 1.5 这样的小数当题号；全角「．」是题号分隔符，后面紧跟数字（如 2．3×4=）也算题号）
    { family: 'dot', pattern: /^(\d{1,3})\s*(?:．|\.(?!\d))\s*/ },
    { family: 'comma', pattern: /^(\d{1,3})\s*[、，,](?!\d)\s*/ },
    { family: 'paren', pattern: /^(\d{1,3})\s*[)）]\s*/ },
    { family: 'colon', pattern: /^(\d{1,3})\s*[:：](?!\d)\s*/ },
    { family: 'ti', pattern: /^第\s*(\d{1,3}|[一二三四五六七八九十]{1,3})\s*题\s*[.．、:：]?\s*/ },
    { family: 'example', pattern: /^(?:例题?|练习|习题)\s*(\d{1,3})\s*[.．、:：]?\s*/ },
    { family: 'q', pattern: /^(?:Q|Question|Problem|Exercise)\s*(\d{1,3})\s*[.．:：)]?\s+/i },
    { family: 'cn', pattern: /^([一二三四五六七八九十]{1,3})\s*[、.．]\s*/ },
];

/** 识别行首的题号；行内容必须在题号后还有文字。行首题型前缀（如「（选做）」）一并计入 prefixLength */
export function matchQuestionNumber(line: string): NumberMatch | null {
    const trimmed = line.replace(LEADING_SPACE, '');
    const prefix = trimmed.match(QUESTION_PREFIX_MARKER)?.[0] ?? '';
    const rest = trimmed.slice(prefix.length);
    for (const { family, pattern } of NUMBER_PATTERNS) {
        const match = rest.match(pattern);
        if (!match || rest.length <= match[0].length) continue;
        const value = chineseToNumber(match[1]);
        if (!Number.isFinite(value) || value <= 0) continue;
        return { value, family, prefixLength: prefix.length + match[0].length, label: match[1] };
    }
    return null;
}

/** 去掉题目开头的顶层题号（只去一次），如 "1．有两根绳子" → "有两根绳子" */
export function stripQuestionNumber(text: string): string {
    const lines = text.split('\n');
    const first = lines[0]?.replace(LEADING_SPACE, '') ?? '';
    const match = matchQuestionNumber(first);
    if (match && match.family !== 'cn') lines[0] = first.slice(match.prefixLength);
    return lines.join('\n');
}

/** 去掉题目开头的点号题号（「1.」「1．」），保留「第1题」等写法；用于图片识别的题干 */
export function stripDottedQuestionNumber(text: string): string {
    const lines = text.split('\n');
    const first = lines[0]?.replace(LEADING_SPACE, '') ?? '';
    const match = matchQuestionNumber(first);
    if (match?.family === 'dot') lines[0] = first.slice(match.prefixLength);
    return lines.join('\n');
}

/** 统一换行、去掉行首缩进与行尾空白 */
export function normalizeLines(text: string): string[] {
    return text.replace(/\r\n?/g, '\n').split('\n').map((line) => line.replace(LEADING_SPACE, '').replace(/[\s　]+$/, ''));
}

/** 送给 AI 分题的行：统一换行、去掉缩进，连续空行压成一个（行号按此编号） */
export function compactLines(text: string): string[] {
    const result: string[] = [];
    for (const line of normalizeLines(text)) {
        if (!line && (result.length === 0 || result[result.length - 1] === '')) continue;
        result.push(line);
    }
    while (result.length > 0 && result[result.length - 1] === '') result.pop();
    return result;
}

/** 把若干行拼为正文：去掉首尾空行，连续空行压成一个 */
export function joinLines(lines: string[]): string {
    const result: string[] = [];
    for (const line of lines) {
        if (!line && (result.length === 0 || result[result.length - 1] === '')) continue;
        result.push(line);
    }
    while (result.length > 0 && result[result.length - 1] === '') result.pop();
    return result.join('\n');
}

/** 行首题号候选（附所在行号） */
export interface Candidate extends NumberMatch {
    line: number;
}

/** 一段编号链及其段首分组标题 */
export interface NumberedSegment {
    chain: Candidate[];
    sectionHeading: string | null;
}

export const SECTION_PATTERN = /^(第[一二三四五六七八九十]+(部分|大题|节)|(Part|Section)\s+[A-Z0-9IVX]+\b)/i;
/** 第X章/第X节开头的作业标题（X 可汉字或数字；后接空白、行尾或括号，避免把正文「第一章介绍了…」当标题） */
const CHAPTER_HEADING = /^第\s*[一二三四五六七八九十\d]{1,3}\s*[章节](?:\s|$|[（(])/;
/** 作业卷/晚课卷等卷面标题，可带日期括号（如「晚课卷 （10月26日-30日）」） */
const VOLUME_HEADING = /^(?:作业卷|晚课卷|练习卷|测试卷|周测卷|月考卷|期中卷|期末卷)(?:\s*[（(][^）)]{1,30}[）)])?$/;
/** 分组标题的最大长度；过长的一行按正文处理 */
const GROUP_HEADING_MAX_LENGTH = 40;
/** 同段内允许的最大题号缺口（8 → 10 缺 9，缺口 2）；缺口 3 易把 OCR 错号吞入前一题 */
const CHAIN_GAP_MAX = 2;
const SECTION_KEYWORD = /(选择|填空|判断|计算|解答|应用|解决问题|操作|作图|阅读|写作|作文|综合|口算|听力|单项|完形|题)/;

/**
 * 判断一行是否是「短分组标题」：无题号、字数少、不像正文的一行（如「兴趣篇」「Part B」）。
 * 为避免把题干内的普通短句误判（如「练习」），要求以明确的结构词结尾（篇/章/节/部分/组）
 * 或为「Part X」「Section X」格式，且其后紧接新一段的 1 号题时才确认。
 */
export function isShortSectionHeading(line: string, followingLines: string[] = []): boolean {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 12) return false;
    // 不以标点结尾（题号、句读、括号都不像标题）
    if (/[。！？!?,，、；;:：.．()（）【】\[\]{}]$/.test(trimmed)) return false;
    // 不含阿拉伯数字（题号）与编号标记
    if (/\d/.test(trimmed)) return false;
    // 不像正文：不含完整句子标点（题目正文通常有句读或较长）
    if (/[。！？!?；;，,]/.test(trimmed)) return false;
    // 必须以明确的结构词结尾或以「Part/Section X」格式出现，避免把普通短句（如「练习」）误判
    const isStructuralHeading = /(篇|章|节|部分|组)$/.test(trimmed) || /^(Part|Section)\s+[A-Z0-9]+$/i.test(trimmed);
    if (!isStructuralHeading) return false;
    // 其后必须紧接新一段从 1 开始的题号（跳过多行材料说明）
    if (followingLines.length) {
        return followingLines.some((next) => {
            const match = matchQuestionNumber(next);
            return match !== null && match.value === 1;
        });
    }
    return true;
}

/**
 * 判断一行是否是明确的「分组标题」：无题号，且为第X章/第X节作业标题、作业卷/晚课卷等卷面标题，
 * 或现有的短分组标题（篇/章/节/部分/组、Part/Section X）。题干正文行不满足这些形式。
 */
export function isGroupHeadingLine(line: string): boolean {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > GROUP_HEADING_MAX_LENGTH) return false;
    // 有题号的行是题干（如「1. 第一章介绍了…」），不是标题
    if (matchQuestionNumber(trimmed)) return false;
    if (CHAPTER_HEADING.test(trimmed) || VOLUME_HEADING.test(trimmed)) return true;
    return isShortSectionHeading(trimmed);
}

/**
 * 从每个候选出发，取同一写法、编号逐个加一的最长序列；分组标题后允许重新从 1 开始。
 * 允许多段编号链：一条链结束后出现分组标题，之后同写法的题号重新从 1 开始递增时开启新段。
 * 同段内允许重复题号（如试卷印刷错误重复「9.」）与少量跳号（如 8 → 10 缺 9），只对同一写法生效。
 */
export function longestChain(candidates: Candidate[], sectionLines: Set<number>): Candidate[] {
    let best: Candidate[] = [];
    for (let start = 0; start < candidates.length; start++) {
        const first = candidates[start];
        const chain: Candidate[] = [first];
        for (let index = start + 1; index < candidates.length; index++) {
            const candidate = candidates[index];
            const last = chain[chain.length - 1];
            if (candidate.family !== first.family) continue;
            const restarted = candidate.value === 1 && [...sectionLines].some((line) => line > last.line && line < candidate.line);
            // 同一写法、同一题号连续重复最多两次（避免把大段重复编号全部吞进一条链）
            const duplicate = candidate.value === last.value
                && (chain.length < 2 || chain[chain.length - 2].value !== candidate.value);
            // 同段内允许小缺口，缺号上限 3
            const gapContinues = candidate.value > last.value && candidate.value - last.value <= CHAIN_GAP_MAX;
            if (candidate.value === last.value + 1 || duplicate || gapContinues || restarted) chain.push(candidate);
        }
        if (chain.length > best.length) best = chain;
    }
    return best;
}

export function isSectionLine(line: string, match: NumberMatch | null, chainFamily: NumberFamily | null): boolean {
    if (isGroupHeadingLine(line) || SECTION_PATTERN.test(line)) return true;
    // 有阿拉伯题号时，「一、选择题」这样的汉字序号是大题标题
    return !!match && match.family === 'cn' && chainFamily !== 'cn' && chainFamily !== null
        && (line.length <= 40 || SECTION_KEYWORD.test(line.slice(0, 20)));
}

/**
 * 把一条链按分组标题切成多段：每当题号回到 1 且前面有分组标题行时开启新段。
 * 返回各段链与段首的分组标题；单段时 sectionHeading 可能为 null（标题由主循环 preamble 处理）。
 */
export function collectSegments(
    chain: Candidate[],
    lines: string[],
    matches: Array<NumberMatch | null>,
    sectionLines: Set<number>,
): NumberedSegment[] {
    if (chain.length < 2) return [];
    const family = chain[0].family;
    // 找出链中所有「题号从 1 开始」的位置（除第一个外）
    const segmentStarts: number[] = [0];
    for (let i = 1; i < chain.length; i++) {
        if (chain[i].value === 1) segmentStarts.push(i);
    }
    if (segmentStarts.length < 2) {
        // 单段：检测段首是否有短分组标题
        const heading = findHeadingBefore(chain[0].line, lines, matches, family, sectionLines);
        return heading !== null ? [{ chain, sectionHeading: heading }] : [];
    }
    // 验证每个分段点前面都有分组标题，否则不拆（保持原有单段行为）
    const segments: NumberedSegment[] = [];
    for (let s = 0; s < segmentStarts.length; s++) {
        const chainStart = segmentStarts[s];
        const chainEnd = s + 1 < segmentStarts.length ? segmentStarts[s + 1] : chain.length;
        const segmentChain = chain.slice(chainStart, chainEnd);
        const heading = s === 0
            ? findHeadingBefore(chain[0].line, lines, matches, family, sectionLines)
            : findHeadingBetween(chain[chainStart - 1].line, chain[chainStart].line, lines, matches, family, sectionLines);
        if (heading === null && s > 0) {
            // 分段点没有分组标题：不拆，把剩余部分并入前一段
            const lastSegment = segments[segments.length - 1];
            lastSegment.chain.push(...segmentChain);
            continue;
        }
        segments.push({ chain: segmentChain, sectionHeading: heading });
    }
    return segments.filter((segment) => segment.chain.length > 0);
}

/** 在一行之前找分组标题（向上扫描；相邻标题被正文行挡住时跳过正文行，但只接受明确分组标题） */
function findHeadingBefore(
    lineIndex: number,
    lines: string[],
    matches: Array<NumberMatch | null>,
    family: NumberFamily,
    sectionLines: Set<number>,
): string | null {
    for (let i = lineIndex - 1; i >= 0; i--) {
        if (!lines[i]) continue;
        if (sectionLines.has(i) || isSectionLine(lines[i], matches[i], family) || isGroupHeadingLine(lines[i]) || isShortSectionHeading(lines[i])) {
            return lines[i];
        }
        // 题号行说明已越过首题前正文；普通正文行可继续向上找被挡住的标题
        if (matches[i]) break;
    }
    return null;
}

/** 在两行之间找分组标题 */
function findHeadingBetween(
    afterLine: number,
    beforeLine: number,
    lines: string[],
    matches: Array<NumberMatch | null>,
    family: NumberFamily,
    sectionLines: Set<number>,
): string | null {
    for (let i = afterLine + 1; i < beforeLine; i++) {
        if (!lines[i]) continue;
        if (sectionLines.has(i) || isSectionLine(lines[i], matches[i], family) || isGroupHeadingLine(lines[i]) || isShortSectionHeading(lines[i])) {
            return lines[i];
        }
    }
    return null;
}

