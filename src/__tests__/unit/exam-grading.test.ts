import { describe, it, expect } from 'vitest';
import { mapExamGradingResult, splitAnswerImage } from '@/lib/exam/exam-grading';
import type { ExamAnswerGradingResult } from '@/lib/ai/types';
import type { SubQuestion } from '@/lib/question/sub-questions';

const subQuestions: SubQuestion[] = [
    { index: 1, stem: '求 x', answer: '2' },
    { index: 2, stem: '求 y', answer: '3' },
];

const single = (verdict: 'correct' | 'partial' | 'wrong', score: number): ExamAnswerGradingResult => ({
    verdict,
    score,
    comment: '评语',
    subResults: [],
});

describe('mapExamGradingResult', () => {
    it('单题按百分比换算本题分值，correct 记为做对', () => {
        expect(mapExamGradingResult(single('correct', 80), 5, [], 'zh')).toEqual({
            result: 'correct',
            isCorrect: true,
            score: 4,
            subResults: null,
            comment: 'AI 判定：正确（80%）。评语',
        });
    });

    it('partial 记为做错但保留百分比与评语；未设分值时不写得分', () => {
        expect(mapExamGradingResult(single('partial', 60), null, [], 'zh')).toMatchObject({
            result: 'wrong',
            isCorrect: false,
            score: null,
            comment: 'AI 判定：部分正确（60%）。评语',
        });
    });

    it('英文评语使用英文判定标签', () => {
        expect(mapExamGradingResult(single('wrong', 0), 10, [], 'en').comment).toBe('AI verdict: Incorrect (0%). 评语');
    });

    it('多小问按本题分值均分各问得分，整题得分取各问之和', () => {
        const grading: ExamAnswerGradingResult = {
            verdict: 'partial',
            score: 65,
            comment: '整体部分正确',
            subResults: [
                { index: 1, verdict: 'correct', score: 100, comment: '第一问正确' },
                { index: 2, verdict: 'partial', score: 30, comment: '第二问缺步骤' },
            ],
        };
        const draft = mapExamGradingResult(grading, 10, subQuestions, 'zh');
        expect(draft.result).toBe('wrong');
        expect(draft.score).toBe(6.5);
        expect(JSON.parse(draft.subResults!)).toEqual([
            { index: 1, result: 'correct', score: 5, wrongAnswerText: null, mistakeAnalysis: 'AI 判定：正确（100%）。第一问正确' },
            { index: 2, result: 'wrong', score: 1.5, wrongAnswerText: null, mistakeAnalysis: 'AI 判定：部分正确（30%）。第二问缺步骤' },
        ]);
    });

    it('多小问缺某问判定时按未判定记为做错', () => {
        const grading: ExamAnswerGradingResult = {
            verdict: 'correct',
            score: 90,
            comment: '整体正确',
            subResults: [{ index: 1, verdict: 'correct', score: 100, comment: '第一问正确' }],
        };
        const rows = JSON.parse(mapExamGradingResult(grading, null, subQuestions, 'zh').subResults!);
        expect(rows[1]).toMatchObject({ index: 2, result: 'wrong', score: null, mistakeAnalysis: 'AI 判定：错误（0%）。未判定' });
    });
});

describe('splitAnswerImage', () => {
    it('拆出 base64 与 MIME 类型', () => {
        expect(splitAnswerImage('data:image/jpeg;base64,QUJD')).toEqual({ base64: 'QUJD', mimeType: 'image/jpeg' });
    });

    it('非图片 Data URI 返回 null', () => {
        expect(splitAnswerImage('data:text/plain;base64,QUJD')).toBeNull();
    });
});
