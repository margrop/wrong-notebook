import { describe, expect, it } from 'vitest';
import { prepareMarkdownMath, separateChoiceOptions } from '@/lib/markdown-math';

describe('题干与选项分行', () => {
    it('题干与 A 选项同行时仍在 A 前分段', () => {
        expect(separateChoiceOptions('计算结果是（ ） A. 4 B. 5 C. 6')).toBe('计算结果是（ ）\n\nA. 4 B. 5 C. 6');
        expect(separateChoiceOptions('下列正确的是（ ）A．1 B．2 C．3')).toBe('下列正确的是（ ）\n\nA．1 B．2 C．3');
        expect(separateChoiceOptions('下列正确的是（ ）  A、1  B、2  C、3')).toBe('下列正确的是（ ）\n\nA、1  B、2  C、3');
    });

    it('逐行排列的普通选项仍在每个选项前分段', () => {
        expect(separateChoiceOptions('下列哪个数是质数？（ ）\nA. 4\nB. 6\nC. 7\nD. 9')).toBe(
            '下列哪个数是质数？（ ）\n\nA. 4\n\nB. 6\n\nC. 7\n\nD. 9',
        );
    });

    it('数字编号开头的选项行保持原样，不把题号与选项拆开', () => {
        const cloze = [
            '1. A. a　B. an　C. the',
            '2. A. answer　B. answered　C. will answer',
            '3. A. joined　B. have joined　C. are joining',
        ].join('\n');
        expect(separateChoiceOptions(cloze)).toBe(cloze);
    });

    it('数字编号开头的选项行经 Markdown 预处理后仍是完整的有序列表项', () => {
        const content = [
            '根据语篇和上下文连贯的要求，从每小题所给的三个选项中选出一个最佳答案。',
            '',
            '1. A. a　B. an　C. the',
            '2. A. answer　B. answered　C. will answer',
            '3. A. joined　B. have joined　C. are joining',
        ].join('\n');
        const prepared = prepareMarkdownMath(content);
        expect(prepared).toBe(content);
        expect(prepared).toContain('1. A. a　B. an　C. the\n2. A. answer　B. answered　C. will answer');
        expect(prepared).not.toContain('1.\n\nA.');
        expect(prepared).not.toContain('the\n\n2.');
    });

    it('其他常见数字编号格式同样保留', () => {
        expect(separateChoiceOptions('1) A. a B. b C. c\n2) A. d B. e C. f')).toBe('1) A. a B. b C. c\n2) A. d B. e C. f');
        expect(separateChoiceOptions('（1）A. a　B. b　C. c\n（2）A. d　B. e　C. f')).toBe(
            '（1）A. a　B. b　C. c\n（2）A. d　B. e　C. f',
        );
        expect(separateChoiceOptions('1、A. a　B. b　C. c\n2、A. d　B. e　C. f')).toBe(
            '1、A. a　B. b　C. c\n2、A. d　B. e　C. f',
        );
    });

    it('普通题干选项与数字编号选项混排时互不影响', () => {
        const content = '下列说法正确的是（ ） A. 甲 B. 乙 C. 丙\n\n1. A. a　B. an　C. the\n2. A. d　B. e　C. f';
        const result = separateChoiceOptions(content);
        expect(result).toContain('下列说法正确的是（ ）\n\nA. 甲 B. 乙 C. 丙');
        expect(result).toContain('1. A. a　B. an　C. the\n2. A. d　B. e　C. f');
    });
});
