/**
 * Markdown 显示前的预处理：先把数学公式片段保护起来，只对公式以外的文字做换行整理，
 * 避免把 \neq、\nabla 中的 "\n" 当作换行，或在 $$…$$ 块内插入空行导致公式无法渲染。
 * 前后端共用，不要引入服务端模块。
 */

// 公式片段：$$…$$、\[…\]、\(…\)、$…$（行内公式不跨行，"\$" 视为转义的美元符号）
const MATH_SEGMENT = /(?<!\\)\$\$[\s\S]+?(?<!\\)\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$(?:\\.|[^$\\\n])+?(?<!\\)\$/g;

// AI 偶尔把命令的反斜杠转义成两个（如 \\frac），在公式内还原；只处理常见命令，避免误伤换行符 "\\"
const DOUBLE_ESCAPED_COMMAND = /(?<!\\)\\\\(?=(?:frac|dfrac|tfrac|sqrt|times|div|cdot|pm|mp|leq?|geq?|neq?|approx|equiv|sim|cong|propto|infty|pi|alpha|beta|gamma|delta|theta|lambda|mu|sigma|omega|angle|triangle|perp|parallel|because|therefore|circ|degree|left|right|sum|prod|int|lim|log|ln|sin|cos|tan|text|mathrm|mathbf|overline|underline|vec|overrightarrow|hat|bar|begin|end|quad|qquad|in|notin|subset|subseteq|cup|cap|emptyset|forall|exists|to|rightarrow|Rightarrow|leftrightarrow|Leftrightarrow|ldots|cdots|dots)(?![a-zA-Z]))/g;

const PLACEHOLDER = (index: number) => `@@MATH${index}@@`;
const PLACEHOLDER_PATTERN = /@@MATH(\d+)@@/g;

// 选择题选项标记：支持行首、空白或句读/括号后的 A. / B．/ C: / D：、(A) / （B），以及行首或双空格/括号后的 A、
const CHOICE_OPTION_GLOBAL = /(?:(?:^|[\s*+\-)）:：。？?；;，,_])([A-D])\s*[.．:：]|(?:^|\s{2,}|[)）:：。？?])([A-D])\s*、|[(（]([A-D])[)）])/gm;

/** 判断文本中是否同时包含 A、B、C 三个选择题选项标记 */
export function hasChoiceOptions(text: string): boolean {
    const letters = new Set(
        Array.from(text.matchAll(CHOICE_OPTION_GLOBAL), (m) => m[1] ?? m[2] ?? m[3]),
    );
    return letters.has('A') && letters.has('B') && letters.has('C');
}

/** 匹配位置之前的行首前缀是否为数字编号（1. / 1、/ 1) / （1）），且编号与选项之间只有空白 */
const NUMBERED_ITEM_PREFIX = /^(?:\s*\d+\s*[.．、)）]|\s*[（(]\d+[)）])$/;

/**
 * 判断题干中的选项标记是否紧跟在一个数字编号之后（如 "1. A. …"、"2) A．…"）。
 * 这类行本身是 Markdown 有序列表项（如完形填空的小题选项），不应把编号与选项拆到不同段落。
 */
function followsNumberedItemPrefix(full: string, matchStart: number, lead: string): boolean {
    const lineStart = full.lastIndexOf('\n', matchStart - 1) + 1;
    return NUMBERED_ITEM_PREFIX.test(full.slice(lineStart, matchStart) + lead);
}

/**
 * 将紧跟在题干同一行后面的选择题首选项（A. / (A) / A、等）拆到新行，
 * 并把选项行前的单个换行升级为指定的分隔符（Markdown 用 "\n\n"，纯文本用 "\n"）。
 * 以数字编号开头的选项行（如 "1. A. …"）保持原样，作为有序列表项交给 Markdown 渲染。
 */
export function separateChoiceOptions(text: string, lineBreak: '\n' | '\n\n' = '\n\n'): string {
    if (!hasChoiceOptions(text)) return text;

    let result = text
        // 题干与 A. / A．/ (A) / （A）在同一行时，在 A 选项前插入换行
        .replace(
            /([^\n\s])[ \t]*((?:A\s*[.．:：]|[(（]A[)）]))(?=[\s\S]*(?:[\s)）:：]B\s*[.．、:：]|[(（]B[)）]))/g,
            (match, lead: string, option: string, offset: number, full: string) =>
                followsNumberedItemPrefix(full, offset, lead) ? match : `${lead}${lineBreak}${option}`,
        )
        // 题干与 A、在同一行（前有双空格或右括号/冒号/问号）时，在 A、前插入换行
        .replace(
            /([^\n\s])(?:\s{2,}|(?<=[)）:：。？?])[ \t]*)(A\s*、)(?=[\s\S]*(?:\sB\s*、|[\s)）]B\s*[.．:：]))/g,
            (match, lead: string, option: string, offset: number, full: string) =>
                followsNumberedItemPrefix(full, offset, lead) ? match : `${lead}${lineBreak}${option}`,
        );

    if (lineBreak === '\n\n') {
        // 选项行前的单换行转为段落换行，避免 ReactMarkdown 将单换行合并回题干同一行
        result = result.replace(
            /(?<!\n)\n[ \t]*(?=(?:[A-D]\s*[.．、:：]|[(（][A-D][)）]))/g,
            '\n\n',
        );
    }
    return result;
}

/** 去掉闭合 $$ 前面原有的缩进或引用前缀（如 "\n  "、"\n> "），还原时按所在容器统一补齐 */
function stripTrailingContainerPrefixLines(text: string): string {
    let end = text.length;
    while (end > 0) {
        const lineStart = text.lastIndexOf('\n', end - 1);
        if (lineStart === -1) break;
        let isPrefixOnly = true;
        for (let i = lineStart + 1; i < end; i++) {
            const ch = text[i];
            if (ch !== ' ' && ch !== '\t' && ch !== '>') {
                isPrefixOnly = false;
                break;
            }
        }
        if (!isPrefixOnly) break;
        end = lineStart;
    }
    return text.slice(0, end);
}

/** 统一公式定界符：\[…\] → $$…$$，\(…\) → $…$，并还原被二次转义的命令 */
function normalizeMathSegment(segment: string): string {
    let math = segment;
    if (math.startsWith('\\[')) {
        math = `$$${math.slice(2, -2)}$$`;
    } else if (math.startsWith('\\(')) {
        math = `$${math.slice(2, -2).trim()}$`;
    }
    math = math.replace(DOUBLE_ESCAPED_COMMAND, '\\');
    // remark-math 要求多行 $$ 块级公式的起止定界符各自独占一行
    if (math.startsWith('$$') && math.includes('\n')) {
        const inner = stripTrailingContainerPrefixLines(
            math
                .slice(2, -2)
                .replace(/\r\n/g, '\n')
                .replace(/^[ \t]*\n/, ''),
        );
        math = `$$\n${inner}\n$$`;
    }
    return math;
}

/** 公式以外文字的整理：字面 "\n" 转为换行，选择题选项与题干分行，句末换行转为分段 */
function normalizeText(text: string): string {
    const withNewlines = text.replace(/\\n/g, '\n');
    const normalized = separateChoiceOptions(withNewlines, '\n\n')
        // 保留已有的空行
        .replace(/\n\n/g, '\n\n###PRESERVE_BREAK###\n\n')
        // 句末标点后的单个换行转为分段
        .replace(/([。！？；])\n(?!\n)/g, '$1\n\n')
        .replace(/([.!?;])\s*\n(?!\n)/g, '$1\n\n')
        // 编号 (1)、①② 后的换行转为分段
        .replace(/(\d+\))\s*\n(?!\n)/g, '$1\n\n')
        .replace(/([①-⑳])\s*\n(?!\n)/g, '$1\n\n')
        // 去掉编号行前的缩进，避免被当作代码块
        .replace(/\n\s+([①-⑳])/g, '\n$1')
        .replace(/\n\s+(\d+\))/g, '\n$1')
        .replace(/\s*###PRESERVE_BREAK###\s*/g, '\n\n');
    return escapeInlineBlankUnderscores(normalizeBoldDelimiters(normalized));
}

/** 只由公式符号组成的整行（不含中文、全角标点和 Markdown 标记） */
const MATH_ONLY_LINE = /^[\\A-Za-z0-9 \t+\-*/=<>()\[\]{}^_,.!|&%~]+$/;
/** 中文或全角标点：整行含这些字符时不自动包公式，交给 AI 修复 */
const CJK_OR_FULLWIDTH = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
const BARE_LATEX_COMMAND = /\\[A-Za-z]{2,}/;

/** 转义的 $…$ 内是否为公式：含命令、运算符或字母；单独的 \$5 价格不算 */
function isMathFormulaBody(body: string): boolean {
    const trimmed = body.trim();
    if (!trimmed || CJK_OR_FULLWIDTH.test(trimmed)) return false;
    return /\\[A-Za-z]+/.test(trimmed) || /[=+\-*/^_<>]/.test(trimmed) || /[A-Za-z]/.test(trimmed);
}

/** 把成对的 \$…\$ 还原为 $…$，只处理公式体，保留价格等字面美元符号 */
function unescapeInlineDollarMath(text: string): string {
    const positions = Array.from(text.matchAll(/\\\$/g), (match) => match.index ?? 0);
    let result = '';
    let cursor = 0;
    let index = 0;
    while (index + 1 < positions.length) {
        const open = positions[index];
        const close = positions[index + 1];
        const body = text.slice(open + 2, close);
        if (isMathFormulaBody(body)) {
            result += `${text.slice(cursor, open)}$${body}$`;
            cursor = close + 2;
            index += 2;
        } else {
            // 前一个 \$ 可能是价格；从后一个继续尝试配对
            index += 1;
        }
    }
    return result + text.slice(cursor);
}

/** 还原被 AI 转义的公式定界符：\$\$…\$\$ → $$…$$，\$…\$ → $…$ */
function normalizeEscapedDollarMath(text: string): string {
    return unescapeInlineDollarMath(text.replace(/\\\$\\\$/g, '$$'));
}

/** 整行只有公式符号、含 LaTeX 命令时自动包成 $…$，避免命令原样显示 */
function wrapBareLatexLines(text: string): string {
    let inFence = false;
    return text.split('\n').map((line) => {
        const trimmed = line.trim();
        if (/^```/.test(trimmed)) {
            inFence = !inFence;
            return line;
        }
        if (inFence || !trimmed || trimmed.includes('@@MATH')) return line;
        // 列表、编号或引用标记所在行不能把标记包进公式
        if (/^(?:[-*+]\s|\d+[.)]\s|>)/.test(trimmed)) return line;
        if (!BARE_LATEX_COMMAND.test(trimmed) || CJK_OR_FULLWIDTH.test(trimmed) || !MATH_ONLY_LINE.test(trimmed)) return line;
        const leading = line.slice(0, line.length - line.trimStart().length);
        return `${leading}$${trimmed}$`;
    }).join('\n');
}

/**
 * 修正 Markdown 加粗的边界：关闭的 ** 紧跟中文/字母时会因右侧字符不是标点而解析失败；
 * 同时把 AI 偶尔写出的 Unicode ∗∗ 还原为 **，并合并单独成行的 ** 围成的加粗块。
 */
function normalizeBoldDelimiters(text: string): string {
    const ascii = text.replace(/∗{2}/g, '**');
    const merged = ascii.replace(
        /(^|\n)\*\*[ \t]*\n([^\n]+(?:\n[^\n]+)*)\n\*\*[ \t]*(?=\n|$)/g,
        '$1**$2**',
    );
    return merged.replace(
        /\*\*([^\n]+?[：:，,；;。.！!？?）)])\*\*(?=[\u4e00-\u9fffA-Za-z0-9])/g,
        '**$1** ',
    );
}


/** 转义单行中非行内代码区域的连续 3+ 下划线（填空横线），避免被解析为 Markdown 加粗/斜体 */
function escapeLineBlankUnderscores(line: string): string {
    let result = '';
    let i = 0;
    while (i < line.length) {
        // 跳过行内代码 `...`（兼容多反引号定界）
        if (line[i] === '`') {
            let tickEnd = i;
            while (tickEnd < line.length && line[tickEnd] === '`') tickEnd++;
            const fence = line.slice(i, tickEnd);
            const closeIdx = line.indexOf(fence, tickEnd);
            if (closeIdx !== -1) {
                result += line.slice(i, closeIdx + fence.length);
                i = closeIdx + fence.length;
                continue;
            }
            result += fence;
            i = tickEnd;
            continue;
        }
        // 跳过已转义字符（如 \_）
        if (line[i] === '\\' && i + 1 < line.length) {
            result += line.slice(i, i + 2);
            i += 2;
            continue;
        }
        if (line[i] === '_') {
            let runEnd = i;
            while (runEnd < line.length && line[runEnd] === '_') runEnd++;
            const runLen = runEnd - i;
            result += runLen >= 3 ? '\\_'.repeat(runLen) : line.slice(i, runEnd);
            i = runEnd;
            continue;
        }
        result += line[i];
        i++;
    }
    return result;
}

/** 保护行内填空下划线（如 ____），保留独占一行的作答横线（<hr class="writing-line">）与代码块 */
function escapeInlineBlankUnderscores(text: string): string {
    let inFence = false;
    return text.split('\n').map((line) => {
        const trimmed = line.trim();
        if (/^```/.test(trimmed)) {
            inFence = !inFence;
            return line;
        }
        if (inFence || /^_[_ \t]*$/.test(trimmed)) {
            return line;
        }
        return escapeLineBlankUnderscores(line);
    }).join('\n');
}

/** 一个公式片段：source 为统一定界符后的源码（$…$ 或 $$…$$） */
export interface MathSegment {
    source: string;
    tex: string;
    displayMode: boolean;
}

/**
 * 取出内容中的公式片段，masked 为把公式换成占位符后的其余文字
 */
export function extractMathSegments(content: string | null | undefined): { masked: string; segments: MathSegment[] } {
    const segments: MathSegment[] = [];
    const extract = (text: string): string => text.replace(MATH_SEGMENT, (raw) => {
        const source = normalizeMathSegment(raw);
        const displayMode = source.startsWith('$$');
        segments.push({ source, tex: source.slice(displayMode ? 2 : 1, displayMode ? -2 : -1), displayMode });
        return PLACEHOLDER(segments.length - 1);
    });
    // 先保护显式公式，再在其余文字中还原被转义的定界符、包裹整行裸命令，最后统一抽取新增公式
    const masked = extract(wrapBareLatexLines(normalizeEscapedDollarMath(extract(content ?? ''))));
    return { masked, segments };
}

interface ContainerContext {
    /** 续行需要保持的容器前缀（列表缩进与引用前缀） */
    prefix: string;
    /** 当前行在容器前缀与列表标记之后是否已有正文 */
    hasText: boolean;
}

/** 提取占位符所在行前面的容器前缀（列表缩进、引用 `>`）与是否已有同行正文 */
function getContainerContext(beforeOnLine: string): ContainerContext {
    const listMatch = beforeOnLine.match(/^([ \t]*(?:>[ \t]?)*)([-*+]|\d+[.)])([ \t]+)(.*)$/);
    if (listMatch) {
        const [, outerPrefix, marker, markerSpace, rest] = listMatch;
        const continuationIndent = ' '.repeat(marker.length + markerSpace.length);
        return {
            prefix: `${outerPrefix}${continuationIndent}`,
            hasText: rest.trim().length > 0,
        };
    }
    const containerMatch = beforeOnLine.match(/^([ \t]*(?:>[ \t]?)*[ \t]*)(.*)$/);
    return {
        prefix: containerMatch?.[1] ?? '',
        hasText: (containerMatch?.[2] ?? beforeOnLine).trim().length > 0,
    };
}

function hasContainerPrefix(line: string, prefix: string): boolean {
    if (line.startsWith(prefix)) return true;
    const trimmed = prefix.trimEnd();
    return trimmed.endsWith('>') && line.startsWith(trimmed);
}

/** 为多行 $$ 块级公式的内部行和闭合 $$ 补齐所在列表/引用容器的前缀，防止闭合 $$ 因缺少缩进提前退出容器 */
function indentBlockMathForContainer(source: string, containerPrefix: string): string {
    if (!containerPrefix) return source;
    const lines = source.split('\n');
    const [open, ...restLines] = lines;
    const close = restLines.pop() ?? '$$';
    const bodyLines = restLines.map((line) => {
        if (!line.trim()) return containerPrefix.includes('>') ? containerPrefix : line;
        return hasContainerPrefix(line, containerPrefix) ? line : `${containerPrefix}${line}`;
    });
    return [open, ...bodyLines, `${containerPrefix}${close}`].join('\n');
}

/** 把 extractMathSegments 留下的占位符还原为公式源码 */
export function restoreMathSegments(masked: string, segments: MathSegment[]): string {
    return masked.replace(PLACEHOLDER_PATTERN, (match, index: string, offset: number, full: string) => {
        const segment = segments[Number(index)];
        if (!segment.displayMode || !segment.source.includes('\n')) {
            return segment.source;
        }
        // 多行 $$ 定界符与同行文字粘连或位于列表/引用内时，补齐前后换行与容器缩进，满足 remark-math 的块级公式语法
        const lineStart = full.lastIndexOf('\n', offset - 1) + 1;
        const container = getContainerContext(full.slice(lineStart, offset));
        const prefix = container.hasText ? `\n${container.prefix}` : '';
        const afterIndex = offset + match.length;
        const nextNewline = full.indexOf('\n', afterIndex);
        const lineEnd = nextNewline === -1 ? full.length : nextNewline;
        const suffix = full.slice(afterIndex, lineEnd).trim().length > 0 ? `\n${container.prefix}` : '';
        const formatted = indentBlockMathForContainer(segment.source, container.prefix);
        return `${prefix}${formatted}${suffix}`;
    });
}

/**
 * 预处理要交给 react-markdown + remark-math 渲染的内容
 */
export function prepareMarkdownMath(content: string | null | undefined): string {
    const { masked, segments } = extractMathSegments(content);
    return restoreMathSegments(normalizeText(masked), segments);
}

/** 保留原文偏移，替换时不重排其他公式、选项或 Markdown。 */
export interface FormulaRange {
    start: number;
    end: number;
    tex: string;
    display: boolean;
}

/** 将指定区间替换为空格（保留换行与字符偏移），用于跳过已识别公式或代码块 */
function maskRanges(text: string, ranges: Array<{ start: number; end: number }>): string {
    if (ranges.length === 0) return text;
    const chars = Array.from(text);
    for (const { start, end } of ranges) {
        for (let i = start; i < end && i < chars.length; i++) {
            if (chars[i] !== '\n') chars[i] = ' ';
        }
    }
    return chars.join('');
}

export function editableFormulas(source: string): FormulaRange[] {
    const result: FormulaRange[] = [];
    const occupied: Array<{ start: number; end: number }> = [];
    // 跳过行内代码与围栏代码，保留字符数以便映射回原文。
    const codeMasked = source.replace(/^`{3,}[^\n]*\n[\s\S]*?^`{3,}[ \t]*$|^~{3,}[^\n]*\n[\s\S]*?^~{3,}[ \t]*$|`+[^`\n]*`+/gm,
        code => code.replace(/[^\n]/g, ' '));

    // 1. 标准定界符公式：$$…$$、\[…\]、\(…\)、$…$
    for (const match of codeMasked.matchAll(MATH_SEGMENT)) {
        const raw = match[0];
        const index = match.index ?? 0;
        if (raw !== source.slice(index, index + raw.length)) continue;
        const normalized = normalizeMathSegment(raw);
        const display = normalized.startsWith('$$');
        const width = display || raw.startsWith('\\(') ? 2 : 1;
        result.push({
            start: index + width,
            end: index + raw.length - width,
            tex: normalized.slice(display ? 2 : 1, display ? -2 : -1).trim(),
            display,
        });
        occupied.push({ start: index, end: index + raw.length });
    }

    // 2. 被转义的块级公式 \$\$…\$\$ 与行内公式 \$…\$（与 prepareMarkdownMath 识别规则对齐）
    let remaining = maskRanges(codeMasked, occupied);
    const escapedRanges: Array<{ start: number; end: number }> = [];
    for (const match of remaining.matchAll(/\\\$\\\$[\s\S]+?\\\$\\\$/g)) {
        const raw = match[0];
        const index = match.index ?? 0;
        const body = raw.slice(4, -4);
        result.push({
            start: index + 4,
            end: index + raw.length - 4,
            tex: body.replace(DOUBLE_ESCAPED_COMMAND, '\\').trim(),
            display: true,
        });
        escapedRanges.push({ start: index, end: index + raw.length });
    }
    remaining = maskRanges(remaining, escapedRanges);

    const escapedDollars = Array.from(remaining.matchAll(/\\\$/g), (m) => m.index ?? 0);
    const inlineEscapedRanges: Array<{ start: number; end: number }> = [];
    let dollarIdx = 0;
    while (dollarIdx + 1 < escapedDollars.length) {
        const open = escapedDollars[dollarIdx];
        const close = escapedDollars[dollarIdx + 1];
        const body = remaining.slice(open + 2, close);
        if (!body.includes('\n') && isMathFormulaBody(body)) {
            result.push({
                start: open + 2,
                end: close,
                tex: body.replace(DOUBLE_ESCAPED_COMMAND, '\\').trim(),
                display: false,
            });
            inlineEscapedRanges.push({ start: open, end: close + 2 });
            dollarIdx += 2;
        } else {
            dollarIdx += 1;
        }
    }
    remaining = maskRanges(remaining, inlineEscapedRanges);

    // 3. 整行裸 LaTeX 公式（与 wrapBareLatexLines 对齐）
    let lineOffset = 0;
    for (const line of remaining.split('\n')) {
        const trimmed = line.trim();
        const rawLine = source.slice(lineOffset, lineOffset + line.length);
        const hasOccupiedOnLine = occupied.some((r) => r.start < lineOffset + line.length && r.end > lineOffset)
            || escapedRanges.some((r) => r.start < lineOffset + line.length && r.end > lineOffset)
            || inlineEscapedRanges.some((r) => r.start < lineOffset + line.length && r.end > lineOffset);
        if (
            !hasOccupiedOnLine
            && trimmed
            && rawLine === line
            && !/^(?:[-*+]\s|\d+[.)]\s|>)/.test(trimmed)
            && BARE_LATEX_COMMAND.test(trimmed)
            && !CJK_OR_FULLWIDTH.test(trimmed)
            && MATH_ONLY_LINE.test(trimmed)
        ) {
            const leading = line.length - line.trimStart().length;
            result.push({
                start: lineOffset + leading,
                end: lineOffset + leading + trimmed.length,
                tex: trimmed.replace(DOUBLE_ESCAPED_COMMAND, '\\'),
                display: false,
            });
        }
        lineOffset += line.length + 1;
    }

    return result.sort((a, b) => a.start - b.start);
}

export function applyFormula(source: string, range: FormulaRange, tex: string): string {
    const before = source.slice(0, range.start);
    const after = source.slice(range.end);
    if (range.start !== range.end) return before + tex + after;
    // 避免相邻的两个行内定界符合并成块公式。
    const left = before.endsWith('$') ? ' ' : '';
    const right = after.startsWith('$') ? ' ' : '';
    return before + left + '$' + tex + '$' + right + after;
}
