import { describe, expect, it } from 'vitest';
import {
    insertMathSnippet,
    isCursorInsideMath,
    MATH_EDITOR_SNIPPETS,
    MORE_MATH_SNIPPETS,
    PRIMARY_MATH_SNIPPETS,
} from '@/lib/math-editor-snippets';
import type { MathSnippet, MathSnippetId } from '@/lib/math-editor-snippets';

const byId = (id: MathSnippetId): MathSnippet => {
    const found = MATH_EDITOR_SNIPPETS.find((s) => s.id === id);
    if (!found) throw new Error(`Missing snippet: ${id}`);
    return found;
};

describe('math-editor-snippets 工具栏片段插入', () => {
    it('主工具栏与更多面板划分完整且无重复 id', () => {
        const ids = MATH_EDITOR_SNIPPETS.map((s) => s.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(PRIMARY_MATH_SNIPPETS.length + MORE_MATH_SNIPPETS.length).toBe(MATH_EDITOR_SNIPPETS.length);
    });

    it('在公式外插入数学片段时自动补齐 $...$ 并将光标定位到占位处', () => {
        const result = insertMathSnippet('已知 ', 3, 3, byId('fraction'));
        expect(result.value).toBe('已知 $\\frac{}{}$');
        // 光标落在 \frac{ 之后（第 1 个花括号内）
        expect(result.value.slice(0, result.selectionStart)).toBe('已知 $\\frac{');
        expect(result.selectionEnd).toBe(result.selectionStart);
    });

    it('在行内公式或块级公式内插入时不重复包裹 $', () => {
        const inlineText = '求 $x + $ 的值';
        expect(isCursorInsideMath(inlineText, 7, 7)).toBe(true);
        const inlineRes = insertMathSnippet(inlineText, 7, 7, byId('fraction'));
        expect(inlineRes.value).toBe('求 $x + \\frac{}{}$ 的值');
        expect(inlineRes.value.slice(0, inlineRes.selectionStart)).toBe('求 $x + \\frac{');

        const blockText = '$$\nx = \n$$';
        const pos = blockText.indexOf('= ') + 2;
        expect(isCursorInsideMath(blockText, pos, pos)).toBe(true);
        const blockRes = insertMathSnippet(blockText, pos, pos, byId('sqrt'));
        expect(blockRes.value).toBe('$$\nx = \\sqrt{}\n$$');
        expect(blockRes.value.slice(0, blockRes.selectionStart)).toBe('$$\nx = \\sqrt{');
    });

    it('选中文本后点击支持包裹的片段时包裹选区并把光标放到待填处', () => {
        const fracRes = insertMathSnippet('求 x+1 的倒数', 2, 5, byId('fraction'));
        expect(fracRes.value).toBe('求 $\\frac{x+1}{}$ 的倒数');
        expect(fracRes.value.slice(0, fracRes.selectionStart)).toBe('求 $\\frac{x+1}{');

        const sqrtRes = insertMathSnippet('求 $a+b$', 3, 6, byId('sqrt'));
        expect(sqrtRes.value).toBe('求 $\\sqrt{a+b}$');
        expect(sqrtRes.value.slice(0, sqrtRes.selectionStart)).toBe('求 $\\sqrt{a+b}');

        const supRes = insertMathSnippet('求 x 的平方', 2, 3, byId('superscript'));
        expect(supRes.value).toBe('求 $x^{}$ 的平方');
        expect(supRes.value.slice(0, supRes.selectionStart)).toBe('求 $x^{');

        const degRes = insertMathSnippet('角为 90', 3, 5, byId('degree'));
        expect(degRes.value).toBe('角为 $90^{\\circ}$');
    });

    it('纯 Markdown 片段（填空下划线、行内公式、块级公式）不额外包裹 $', () => {
        const blankRes = insertMathSnippet('结果是', 3, 3, byId('blank'));
        expect(blankRes.value).toBe('结果是____');
        expect(blankRes.selectionStart).toBe(7);

        const inlineMathRes = insertMathSnippet('求', 1, 1, byId('inlineMath'));
        expect(inlineMathRes.value).toBe('求$ $');
        expect(inlineMathRes.selectionStart).toBe(2);
        expect(inlineMathRes.selectionEnd).toBe(3);

        // 选中 $ $ 中的空格再点击分数，能直接替换空格且不重复套 $
        const chained = insertMathSnippet(
            inlineMathRes.value,
            inlineMathRes.selectionStart,
            inlineMathRes.selectionEnd,
            byId('fraction'),
        );
        expect(chained.value).toBe('求$\\frac{}{}$');

        const blockMathRes = insertMathSnippet('x=1', 0, 3, byId('blockMath'));
        expect(blockMathRes.value).toBe('$$\nx=1\n$$');
    });

    it('与相邻的 $ 分隔空格避免合并为 $$，并在公式内防止命令与后续字母粘连', () => {
        const leftAdj = insertMathSnippet('$a$', 3, 3, byId('times'));
        expect(leftAdj.value).toBe('$a$ $\\times$');

        const rightAdj = insertMathSnippet('$b$', 0, 0, byId('times'));
        expect(rightAdj.value).toBe('$\\times$ $b$');

        const inlineAdj = insertMathSnippet('$a$$b$', 3, 3, byId('inlineMath'));
        expect(inlineAdj.value).toBe('$a$ $ $ $b$');

        const cmdBeforeLetter = insertMathSnippet('$ab$', 2, 2, byId('times'));
        expect(cmdBeforeLetter.value).toBe('$a\\times b$');
        expect(cmdBeforeLetter.selectionStart).toBe(9);
    });

    it('忽略转义的 \\$ 和代码块，并安全钳制越界光标与无标记模板', () => {
        expect(isCursorInsideMath('价格 \\$5 与 `$x$`', 6, 6)).toBe(false);
        expect(isCursorInsideMath('价格 \\$5 与 `$x$`', 12, 12)).toBe(false);

        const plainSnippet: MathSnippet = {
            id: 'pi',
            symbol: 'π',
            template: '\\pi',
            math: true,
        };
        const clamped = insertMathSnippet('ab', -5, 99, plainSnippet);
        expect(clamped.value).toBe('$\\pi$');
        expect(clamped.selectionStart).toBe(4);
    });
});
