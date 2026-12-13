import { describe, expect, it } from 'vitest';
import { generateAnalyzeRequest } from '@/lib/ai/prompt-requests';
import { generateAnalyzePrompt } from '@/lib/ai/prompts/analyze';
import { DIFFICULTY_STARS_RULES, FIGURE_BOX_RULES, LATEX_RULES } from '@/lib/ai/prompts/shared';

function countOccurrences(haystack: string, needle: string): number {
    if (!needle) return 0;
    return haystack.split(needle).length - 1;
}

describe('analyze 提示词去重与前缀缓存稳定性', () => {
    it('默认模板不再重复拼接 LaTeX、难度星级与配图框规则', () => {
        const prompt = generateAnalyzePrompt('zh', 8, '数学', {}, '初二上');
        expect(countOccurrences(prompt, LATEX_RULES)).toBe(1);
        expect(countOccurrences(prompt, DIFFICULTY_STARS_RULES)).toBe(1);
        expect(countOccurrences(prompt, FIGURE_BOX_RULES)).toBe(1);
    });

    it('切换学科、年级或附带参考文字时，系统提示词前段静态规则前缀保持一致', () => {
        const mathReq = generateAnalyzeRequest('zh', 8, '数学', { prefetchedMathTags: ['一次函数'] }, '初二上');
        const engReq = generateAnalyzeRequest('zh', 10, '英语', { prefetchedEnglishTags: ['定语从句'] }, '高一上');
        const refReq = generateAnalyzeRequest('zh', 8, '数学', { prefetchedMathTags: ['一次函数'] }, '初二上', '方程组参考文字层');

        // 统计共同前缀长度：固定静态规则应超过 1500 字符且完全一致
        const commonPrefixLen = (a: string, b: string) => {
            let i = 0;
            while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
            return i;
        };

        expect(commonPrefixLen(mathReq.system, engReq.system)).toBeGreaterThan(1500);
        expect(commonPrefixLen(mathReq.system, refReq.system)).toBeGreaterThan(1500);
        // 参考文字说明追加在末尾而非覆盖前缀
        expect(refReq.system.startsWith(mathReq.system)).toBe(true);
    });
});
