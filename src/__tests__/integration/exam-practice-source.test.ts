import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    getServerSession: vi.fn(),
    userFindUnique: vi.fn(),
    subjectFindMany: vi.fn(),
    practiceQuestionFindMany: vi.fn(),
    examPaperCreate: vi.fn(),
    consumeAiQuota: vi.fn(),
    recordEvent: vi.fn(),
}));

vi.mock('next-auth', () => ({ getServerSession: mocks.getServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/ai-quota', () => ({ consumeAiQuota: mocks.consumeAiQuota }));
vi.mock('@/lib/telemetry/server', () => ({ recordEvent: mocks.recordEvent }));
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: { findUnique: mocks.userFindUnique },
        subject: { findMany: mocks.subjectFindMany },
        practiceQuestion: { findMany: mocks.practiceQuestionFindMany },
        examPaper: { create: mocks.examPaperCreate },
        paperGroup: { count: vi.fn() },
    },
}));

import { POST } from '@/app/api/exams/route';

describe('POST /api/exams (source: practice-questions)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getServerSession.mockResolvedValue({ user: { email: 'student@example.com' }, expires: '2099-01-01' });
        mocks.userFindUnique.mockResolvedValue({ id: 'u1', email: 'student@example.com', isActive: true, masteryThreshold: 50 });
        mocks.subjectFindMany.mockResolvedValue([{ id: 'sub-1', name: '数学', userId: 'u1', subjectKey: 'math' }]);
        mocks.examPaperCreate.mockResolvedValue({
            id: 'paper-1',
            title: '变式题测试卷',
            requestedCount: 2,
            _count: { questions: 2 },
        });
    });

    it('从提升页变式题直出组卷，不消耗 AI 额度并保留原错题关联用于作答回填', async () => {
        const candidateRows = [
            {
                id: 'pq-1',
                subject: '数学',
                difficulty: 'hard',
                questionText: '变式题 A：$x^2=4$',
                answerText: '$x=\pm 2$',
                analysis: '开平方',
                figureSvg: null,
                errorItemId: 'err-1',
                errorItem: {
                    id: 'err-1',
                    subjectId: 'sub-1',
                    shortId: 'abc111',
                    seqNo: 1001,
                    questionType: 'calculation',
                    difficultyStars: 4,
                    knowledgePoints: null,
                    tags: [{ name: '方程' }],
                },
                attempts: [],
            },
            {
                id: 'pq-2',
                subject: '数学',
                difficulty: 'hard',
                questionText: '变式题 B：$y=2x+1$',
                answerText: '$k=2$',
                analysis: '一次函数斜率',
                figureSvg: '<svg></svg>',
                errorItemId: null,
                errorItem: null,
                attempts: [],
            },
        ];
        mocks.practiceQuestionFindMany
            .mockResolvedValueOnce(candidateRows)
            .mockResolvedValueOnce(candidateRows);

        const res = await POST(new Request('http://localhost/api/exams', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                subjectIds: ['sub-1'],
                source: 'practice-questions',
                mode: 'generate', // 即便传入 generate，变式题来源也应直出且不扣 AI 额度
                difficulty: 'hard',
                practiceStatus: 'unattempted',
                scope: 'all',
                count: 2,
                title: '变式题测试卷',
            }),
        }));

        expect(res.status).toBe(201);
        expect(mocks.consumeAiQuota).not.toHaveBeenCalled();
        expect(mocks.examPaperCreate).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                mode: 'original',
                status: 'ready',
                questions: {
                    create: expect.arrayContaining([
                        expect.objectContaining({
                            errorItemId: 'err-1',
                            questionText: '变式题 A：$x^2=4$',
                            status: 'ready',
                        }),
                        expect.objectContaining({
                            errorItemId: null,
                            questionText: '变式题 B：$y=2x+1$',
                            status: 'ready',
                        }),
                    ]),
                },
            }),
        }));
    });

    it('没有符合条件的变式题时返回 400 NO_SOURCE_ITEMS', async () => {
        mocks.practiceQuestionFindMany.mockResolvedValueOnce([]);

        const res = await POST(new Request('http://localhost/api/exams', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                subjectIds: ['sub-1'],
                source: 'practice-questions',
                scope: 'all',
                count: 5,
            }),
        }));

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ message: 'NO_SOURCE_ITEMS' });
    });
});
