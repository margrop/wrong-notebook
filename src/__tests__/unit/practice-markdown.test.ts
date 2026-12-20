import { describe, expect, it } from 'vitest';
import { buildPracticeMarkdownFilename, formatPracticeQuestionMarkdown } from '@/lib/practice/practice-markdown';

describe('practice-markdown', () => {
    const sample = {
        id: 'pq_123456789',
        subject: '数学',
        difficulty: 'hard',
        questionText: '已知 $x^2 - 5x + 6 = 0$，求 $x$ 的值。',
        answerText: '$x = 2$ 或 $x = 3$',
        analysis: '因式分解得 $(x - 2)(x - 3) = 0$。',
        errorItem: {
            id: 'e1',
            shortId: 'abc123',
            seqNo: 1008,
            questionText: '原题',
            subject: { id: 's1', name: '初二数学' },
            tags: [{ name: '一元二次方程' }, { name: '因式分解' }],
        },
    };

    it('导出中文 Markdown 并完整保留 LaTeX、知识点、难度与来源原题', () => {
        const md = formatPracticeQuestionMarkdown(sample, { language: 'zh' });
        expect(md).toContain('# 变式练习题');
        expect(md).toContain('- **学科**：初二数学');
        expect(md).toContain('- **难度**：困难');
        expect(md).toContain('- **知识点**：一元二次方程、因式分解');
        expect(md).toContain('- **来源原题**：#1008');
        expect(md).toContain('## 题目\n\n已知 $x^2 - 5x + 6 = 0$，求 $x$ 的值。');
        expect(md).toContain('## 答案\n\n$x = 2$ 或 $x = 3$');
        expect(md).toContain('## 解析\n\n因式分解得 $(x - 2)(x - 3) = 0$。');
    });

    it('支持英文格式并在原错题已删除时回退到变式题学科', () => {
        const md = formatPracticeQuestionMarkdown({ ...sample, errorItem: null, subject: 'Math' }, { language: 'en' });
        expect(md).toContain('# Practice Variant');
        expect(md).toContain('- **Subject**: Math');
        expect(md).toContain('- **Difficulty**: Hard');
        expect(md).not.toContain('Knowledge Points');
        expect(md).not.toContain('Original Question');
    });

    it('生成安全的 Markdown 下载文件名', () => {
        expect(buildPracticeMarkdownFilename(sample)).toBe('practice-variant-1008.md');
        expect(buildPracticeMarkdownFilename({ id: 'pq_abcdef123', errorItem: null })).toBe('practice-variant-pq_abcde.md');
    });
});
