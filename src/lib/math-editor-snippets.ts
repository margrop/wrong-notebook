import { editableFormulas } from "./markdown-math";

export type MathSnippetId =
    | "fraction"
    | "superscript"
    | "subscript"
    | "sqrt"
    | "times"
    | "div"
    | "degree"
    | "blank"
    | "inlineMath"
    | "le"
    | "ge"
    | "neq"
    | "approx"
    | "pm"
    | "angle"
    | "triangle"
    | "perp"
    | "parallel"
    | "cong"
    | "sim"
    | "pi"
    | "arrow"
    | "cases"
    | "blockMath";

export interface MathSnippet {
    /** 稳定标识，用于 React key、i18n 文案查找与单元测试 */
    id: MathSnippetId;
    /** 工具栏按钮上展示的紧凑符号 */
    symbol: string;
    /** 无选中文本时插入的模板；用单个 `|` 标记光标位置，`[...]` 标记插入后选中的占位区间 */
    template: string;
    /** 有非空选中文本时的包裹方式 */
    wrap?: {
        before: string;
        after: string;
        /** 插入后光标相对包裹结果末尾的回退偏移（默认 0，即落在末尾） */
        cursorOffsetFromEnd?: number;
    };
    /** 为 true 时若光标不在公式内，自动补齐外层 `$...$` */
    math: boolean;
    /** 为 true 时归入「更多符号」折叠面板 */
    more?: boolean;
}

export interface SnippetInsertResult {
    value: string;
    selectionStart: number;
    selectionEnd: number;
}

export const MATH_EDITOR_SNIPPETS: readonly MathSnippet[] = [
    // 高频常驻符号
    {
        id: "fraction",
        symbol: "a/b",
        template: "\\frac{|}{}",
        wrap: { before: "\\frac{", after: "}{}", cursorOffsetFromEnd: 1 },
        math: true,
    },
    {
        id: "superscript",
        symbol: "x²",
        template: "^{|}",
        wrap: { before: "", after: "^{}", cursorOffsetFromEnd: 1 },
        math: true,
    },
    {
        id: "subscript",
        symbol: "xₙ",
        template: "_{|}",
        wrap: { before: "", after: "_{}", cursorOffsetFromEnd: 1 },
        math: true,
    },
    {
        id: "sqrt",
        symbol: "√",
        template: "\\sqrt{|}",
        wrap: { before: "\\sqrt{", after: "}" },
        math: true,
    },
    { id: "times", symbol: "×", template: "\\times|", math: true },
    { id: "div", symbol: "÷", template: "\\div|", math: true },
    {
        id: "degree",
        symbol: "°",
        template: "^{\\circ}|",
        wrap: { before: "", after: "^{\\circ}" },
        math: true,
    },
    { id: "blank", symbol: "____", template: "____|", math: false },
    {
        id: "inlineMath",
        symbol: "$ $",
        template: "$[ ]$",
        wrap: { before: "$", after: "$" },
        math: false,
    },

    // 更多符号（折叠面板）
    { id: "le", symbol: "≤", template: "\\le|", math: true, more: true },
    { id: "ge", symbol: "≥", template: "\\ge|", math: true, more: true },
    { id: "neq", symbol: "≠", template: "\\neq|", math: true, more: true },
    { id: "approx", symbol: "≈", template: "\\approx|", math: true, more: true },
    { id: "pm", symbol: "±", template: "\\pm|", math: true, more: true },
    { id: "angle", symbol: "∠", template: "\\angle|", math: true, more: true },
    { id: "triangle", symbol: "△", template: "\\triangle|", math: true, more: true },
    { id: "perp", symbol: "⊥", template: "\\perp|", math: true, more: true },
    { id: "parallel", symbol: "∥", template: "\\parallel|", math: true, more: true },
    { id: "cong", symbol: "≌", template: "\\cong|", math: true, more: true },
    { id: "sim", symbol: "∽", template: "\\sim|", math: true, more: true },
    { id: "pi", symbol: "π", template: "\\pi|", math: true, more: true },
    { id: "arrow", symbol: "→", template: "\\rightarrow|", math: true, more: true },
    {
        id: "cases",
        symbol: "{ }",
        template: "\\begin{cases}\n|\n\\end{cases}",
        wrap: { before: "\\begin{cases}\n", after: "\n\\end{cases}" },
        math: true,
        more: true,
    },
    {
        id: "blockMath",
        symbol: "$$",
        template: "$$\n|\n$$",
        wrap: { before: "$$\n", after: "\n$$" },
        math: false,
        more: true,
    },
];

export const PRIMARY_MATH_SNIPPETS = MATH_EDITOR_SNIPPETS.filter((s) => !s.more);
export const MORE_MATH_SNIPPETS = MATH_EDITOR_SNIPPETS.filter((s) => s.more);

/** 判断选区是否完整位于某个可编辑数学公式定界符内部 */
export function isCursorInsideMath(source: string, selectionStart: number, selectionEnd: number): boolean {
    const formulas = editableFormulas(source);
    return formulas.some((f) => f.start <= selectionStart && selectionEnd <= f.end);
}

/** 解析模板中的光标 `|` 或选中区间 `[...]` */
function parseTemplate(template: string): { text: string; start: number; end: number } {
    const rangeMatch = template.match(/\[([^\]]*)\]/);
    if (rangeMatch && rangeMatch.index !== undefined) {
        const inner = rangeMatch[1];
        const before = template.slice(0, rangeMatch.index);
        const after = template.slice(rangeMatch.index + rangeMatch[0].length);
        return {
            text: before + inner + after,
            start: before.length,
            end: before.length + inner.length,
        };
    }
    const pipeIndex = template.indexOf("|");
    if (pipeIndex !== -1) {
        return {
            text: template.slice(0, pipeIndex) + template.slice(pipeIndex + 1),
            start: pipeIndex,
            end: pipeIndex,
        };
    }
    return { text: template, start: template.length, end: template.length };
}

/**
 * 在指定选区插入数学或 Markdown 片段：
 * - 若为数学片段且光标不在公式内，自动补齐外层 `$...$`（并避免与相邻 `$` 粘连成 `$$`）；
 * - 若选中了非空文本且片段支持 `wrap`，将选中文本包裹进模板；
 * - 若在公式内插入以字母结尾的 LaTeX 命令且紧邻后续字母，自动补空格避免命令粘连。
 */
export function insertMathSnippet(
    source: string,
    selectionStart: number,
    selectionEnd: number,
    snippet: MathSnippet,
): SnippetInsertResult {
    const clampedStart = Math.max(0, Math.min(selectionStart, source.length));
    const clampedEnd = Math.max(clampedStart, Math.min(selectionEnd, source.length));
    const before = source.slice(0, clampedStart);
    const selected = source.slice(clampedStart, clampedEnd);
    const after = source.slice(clampedEnd);

    let innerText: string;
    let cursorStart: number;
    let cursorEnd: number;

    if (selected.trim().length > 0 && snippet.wrap) {
        innerText = `${snippet.wrap.before}${selected}${snippet.wrap.after}`;
        const offset = innerText.length - (snippet.wrap.cursorOffsetFromEnd ?? 0);
        cursorStart = offset;
        cursorEnd = offset;
    } else {
        const parsed = parseTemplate(snippet.template);
        innerText = parsed.text;
        cursorStart = parsed.start;
        cursorEnd = parsed.end;
    }

    const insideMath = isCursorInsideMath(source, clampedStart, clampedEnd);
    const shouldWrapDollar = snippet.math && !insideMath;

    let inserted = innerText;
    let prefixLength = 0;

    if (shouldWrapDollar) {
        const leftPad = before.endsWith("$") ? " " : "";
        const rightPad = after.startsWith("$") ? " " : "";
        inserted = `${leftPad}$${innerText}$${rightPad}`;
        prefixLength = leftPad.length + 1;
    } else if (snippet.id === "inlineMath") {
        const leftPad = before.endsWith("$") ? " " : "";
        const rightPad = after.startsWith("$") ? " " : "";
        inserted = `${leftPad}${innerText}${rightPad}`;
        prefixLength = leftPad.length;
    } else if (
        snippet.math &&
        insideMath &&
        /[a-zA-Z]$/.test(innerText) &&
        /^[a-zA-Z]/.test(after)
    ) {
        inserted = `${innerText} `;
        if (cursorStart === innerText.length && cursorEnd === innerText.length) {
            cursorStart = inserted.length;
            cursorEnd = inserted.length;
        }
    }

    return {
        value: before + inserted + after,
        selectionStart: clampedStart + prefixLength + cursorStart,
        selectionEnd: clampedStart + prefixLength + cursorEnd,
    };
}
