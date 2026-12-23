import { describe, expect, it } from 'vitest';
import { applyFormula, editableFormulas } from '@/lib/markdown-math';

describe('可视化公式编辑', () => {
    it('只替换选中的重复公式，原文的空白、换行和其他公式保持不变', () => {
        const text = '题目  $x=2$\r\n\n- 再算 $x=2$。';
        const formulas = editableFormulas(text);
        expect(formulas).toHaveLength(2);
        expect(applyFormula(text, formulas[1], 'x=8')).toBe('题目  $x=2$\r\n\n- 再算 $x=8$。');
    });

    it.each([
        ['$a$', '$b$', false],
        ['$$a$$', '$$b$$', true],
        ['\\(a\\)', '\\(b\\)', false],
        ['\\[a\\]', '\\[b\\]', true],
    ])('保留定界符 %s', (text, expected, display) => {
        const [formula] = editableFormulas(text);
        expect(formula).toMatchObject({ tex: 'a', display });
        expect(applyFormula(text, formula, 'b')).toBe(expected);
    });

    it('忽略代码示例和转义的美元符号', () => {
        const text = '价格 \\$3，`$x$`\n```tex\n$y$\n```\n$z$';
        expect(editableFormulas(text).map(f => f.tex)).toEqual(['z']);
    });

    it('在光标位置插入新公式', () => {
        expect(applyFormula('已知。', { start: 2, end: 2, display: false, tex: '' }, 'a=3')).toBe('已知$a=3$。');
        expect(applyFormula('$x$', { start: 3, end: 3, display: false, tex: '' }, 'b')).toBe('$x$ $b$');
    });
});
