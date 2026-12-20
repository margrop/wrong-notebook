import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    subjectFindMany: vi.fn(),
    practiceQuestionFindMany: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
    prisma: {
        subject: { findMany: mocks.subjectFindMany },
        practiceQuestion: { findMany: mocks.practiceQuestionFindMany },
    },
}));

import { selectPracticeExamSourceItems } from '@/lib/exam/exam-source-practice';

describe('selectPracticeExamSourceItems', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.subjectFindMany.mockResolvedValue([
            { id: 'sub-math', name: '数学', subjectKey: 'math' },
        ]);
    });

    it('按错题本、知识点、难度与作答状态筛选变式题，并兼容原题已删除的变式题', async () => {
        mocks.practiceQuestionFindMany.mockResolvedValue([
            {
                id: 'pq-1',
                subject: '数学',
                difficulty: 'medium',
                questionText: '变式题 1',
                errorItemId: 'e-1',
                errorItem: {
                    id: 'e-1',
                    subjectId: 'sub-math',
                    shortId: 's11111',
                    seqNo: 1001,
                    questionType: 'choice',
                    difficultyStars: 3,
                    knowledgePoints: null,
                    tags: [{ name: '二次函数' }],
                },
                attempts: [],
            },
            {
                id: 'pq-2',
                subject: '数学',
                difficulty: 'medium',
                questionText: '变式题 2',
                errorItemId: 'e-2',
                errorItem: {
                    id: 'e-2',
                    subjectId: 'sub-math',
                    shortId: 's22222',
                    seqNo: 1002,
                    questionType: 'calculation',
                    difficultyStars: 4,
                    knowledgePoints: null,
                    tags: [{ name: '二次函数' }],
                },
                attempts: [{ result: 'wrong', isCorrect: false, createdAt: new Date('2026-12-19T00:00:00Z') }],
            },
            {
                id: 'pq-3',
                subject: '数学',
                difficulty: 'medium',
                questionText: '原题已删除的变式题 3',
                errorItemId: null,
                errorItem: null,
                attempts: [],
            },
            {
                id: 'pq-other',
                subject: '英语',
                difficulty: 'medium',
                questionText: '英语变式题',
                errorItemId: 'e-3',
                errorItem: {
                    id: 'e-3',
                    subjectId: 'sub-en',
                    shortId: 's33333',
                    seqNo: 1003,
                    questionType: null,
                    difficultyStars: 2,
                    knowledgePoints: null,
                    tags: [{ name: '时态' }],
                },
                attempts: [],
            },
        ]);

        // 按知识点 + 上次答错筛选
        const wrongOnly = await selectPracticeExamSourceItems('u1', {
            subjectIds: ['sub-math'],
            tagNames: ['二次函数'],
            difficulty: 'medium',
            practiceStatus: 'wrong',
            scope: 'all',
            count: 10,
        });
        expect(wrongOnly.map((item) => item.id)).toEqual(['pq-2']);

        // 未作答筛选（含原题已删除但学科匹配的变式题）
        const unattempted = await selectPracticeExamSourceItems('u1', {
            subjectIds: ['sub-math'],
            practiceStatus: 'unattempted',
            scope: 'all',
            count: 10,
        });
        expect(unattempted.map((item) => item.id).sort()).toEqual(['pq-1', 'pq-3']);
    });
});
