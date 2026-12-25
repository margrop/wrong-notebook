/**
 * /api/exams 错题试卷 API 集成测试
 */
import { NextResponse } from 'next/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { masteryStatusWhere } from '@/lib/mastery-status';
import type { ExamSelection } from '@/lib/exam/exam';

const mocks = vi.hoisted(() => {
    const tx = {
        practiceRecord: { create: vi.fn(), update: vi.fn(), delete: vi.fn() },
        examQuestion: { update: vi.fn() },
        examPaper: { update: vi.fn() },
    };
    return {
        tx,
        user: { findUnique: vi.fn() },
        subject: { findMany: vi.fn() },
        errorItem: { findMany: vi.fn() },
        examPaper: { create: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn(), delete: vi.fn() },
        examQuestion: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
        bankQuestion: { findMany: vi.fn(), findUnique: vi.fn() },
        practiceRecord: { updateMany: vi.fn() },
        transaction: vi.fn(async (arg: ((client: typeof tx) => Promise<unknown>) | Promise<unknown>[]) => (
            Array.isArray(arg) ? Promise.all(arg) : arg(tx)
        )),
        generateSimilarQuestion: vi.fn(),
        reanswerQuestion: vi.fn(),
        scheduleMasteryEvaluation: vi.fn(),
        session: { user: { email: 'user@example.com' }, expires: '2099-01-01' },
    };
});

vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.user,
        subject: mocks.subject,
        errorItem: mocks.errorItem,
        examPaper: mocks.examPaper,
        examQuestion: mocks.examQuestion,
        bankQuestion: mocks.bankQuestion,
        practiceRecord: mocks.practiceRecord,
        customQuestionType: { findMany: vi.fn(async () => []) },
        $transaction: mocks.transaction,
    },
}));
vi.mock('@/lib/ai', () => ({ getAIService: vi.fn(() => ({ generateSimilarQuestion: mocks.generateSimilarQuestion, reanswerQuestion: mocks.reanswerQuestion })) }));
vi.mock('@/lib/mastery', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/mastery')>()),
    scheduleMasteryEvaluation: mocks.scheduleMasteryEvaluation,
}));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: vi.fn(() => 'Asia/Shanghai') }));
vi.mock('@/lib/ai-quota', () => ({ consumeAiQuota: vi.fn(() => Promise.resolve(null)) }));

import { POST as CREATE, GET as LIST } from '@/app/api/exams/route';
import { GET as DETAIL, PATCH as UPDATE_SCALE, DELETE } from '@/app/api/exams/[id]/route';
import { POST as RESULTS } from '@/app/api/exams/[id]/results/route';
import { POST as REGENERATE } from '@/app/api/exams/[id]/questions/[questionId]/regenerate/route';
import { generateExamPaper } from '@/lib/exam/exam';
import { getAppTimeZone } from '@/lib/config';
import { resetBackgroundTasksForTest } from '@/lib/background-tasks';

const json = (url: string, method: string, body: object) => new Request(url, {
    method,
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
});
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe('/api/exams', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetBackgroundTasksForTest();
        mocks.user.findUnique.mockResolvedValue({ id: 'user-1' });
        mocks.examPaper.count.mockResolvedValue(0);
        // 后台生成在测试中立即结束
        mocks.examPaper.findUnique.mockResolvedValue(null);
        // 掌握度触发前按 id 查询写权限；默认当前用户为各错题所有者
        mocks.errorItem.findMany.mockImplementation(async ({ where }: { where: { id?: { in?: string[] } } }) =>
            (where.id?.in ?? []).map((id) => ({ id, userId: 'user-1', subjectId: null })));
    });

    describe('POST 创建试卷', () => {
        const options = { subjectIds: ['s1'], scope: 'unmastered', count: 2, difficulty: 'hard' };

        it.each([['Asia/Shanghai', '11:27'], ['UTC', '03:27']])('默认标题按全局时区 %s 生成时间', async (timeZone, time) => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-10-19T03:27:00Z'));
            vi.mocked(getAppTimeZone).mockReturnValueOnce(timeZone);
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue([{ id: 'e1', shortId: 'AAAAAA', questionText: '题1', _count: { practiceRecords: 0 } }]);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 2, _count: { questions: 1 } });
            try {
                expect((await CREATE(json('http://localhost/api/exams', 'POST', options))).status).toBe(201);
                expect(mocks.examPaper.create.mock.calls[0][0].data.title).toBe(`数学 2026-10-19 ${time}`);
            } finally {
                vi.useRealTimers();
            }
        });

        const practicedItems = [
            { id: 'e1', shortId: 'AAAAAA', questionText: '题1', _count: { practiceRecords: 5 } },
            { id: 'e2', shortId: 'BBBBBB', questionText: '题2', _count: { practiceRecords: 0 } },
            { id: 'e3', shortId: 'CCCCCC', questionText: '题3', _count: { practiceRecords: 1 } },
        ];

        it('完全随机抽题并记录来源短 ID', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue(practicedItems);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 2, _count: { questions: 2 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', { ...options, pickRule: 'random' }));

            expect(response.status).toBe(201);
            const where = mocks.errorItem.findMany.mock.calls[0][0].where;
            expect(where).toMatchObject({
                userId: 'user-1',
                subjectId: { in: ['s1'] },
                AND: [{ OR: [masteryStatusWhere('new', 50), masteryStatusWhere('reviewing', 50)] }],
            });
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            expect(created.questions.create).toHaveLength(2);
            for (const question of created.questions.create) {
                expect(['AAAAAA', 'BBBBBB', 'CCCCCC']).toContain(question.sourceShortId);
            }
            expect(created).toMatchObject({ userId: 'user-1', scope: 'unmastered', difficulty: 'hard', requestedCount: 2 });
        });

        it('默认优先抽取练习次数少的题目', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue(practicedItems);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 2, _count: { questions: 2 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', options));

            expect(response.status).toBe(201);
            expect(mocks.errorItem.findMany.mock.calls[0][0].select._count).toEqual({ select: { practiceRecords: true, examQuestions: true } });
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            expect(created.questions.create.map((question: { errorItemId: string }) => question.errorItemId)).toEqual(['e2', 'e3']);
        });

        it('优先练习较少时，同练习次数下优先抽取未出现在已有试卷中的题目', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue([
                { id: 'e1', shortId: 'AAAAAA', questionText: '题1', _count: { practiceRecords: 1, examQuestions: 2 } },
                { id: 'e2', shortId: 'BBBBBB', questionText: '题2', _count: { practiceRecords: 0, examQuestions: 1 } },
                { id: 'e3', shortId: 'CCCCCC', questionText: '题3', _count: { practiceRecords: 0, examQuestions: 0 } },
                { id: 'e4', shortId: 'DDDDDD', questionText: '题4', _count: { practiceRecords: 1, examQuestions: 0 } },
            ]);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 3, _count: { questions: 3 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', { ...options, count: 3 }));

            expect(response.status).toBe(201);
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            expect(created.questions.create.map((question: { errorItemId: string }) => question.errorItemId)).toEqual(['e3', 'e2', 'e4']);
        });

        it('指定题号按输入顺序出题，题数按题号个数计算并忽略范围筛选', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue([
                { id: 'e1', shortId: 'AAAAAA', seqNo: 1001, questionText: '题1', questionType: 'calculation', difficultyStars: 2, _count: { practiceRecords: 0, examQuestions: 0 } },
                { id: 'e2', shortId: 'BBBBBB', seqNo: 1002, questionText: '题2', questionType: 'solution', difficultyStars: 3, _count: { practiceRecords: 0, examQuestions: 0 } },
            ]);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 2, _count: { questions: 2 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], scope: 'mastered', count: 10, difficulty: 'medium',
                questionIds: ['BBBBBB', '#1001'],
            }));

            expect(response.status).toBe(201);
            expect(mocks.errorItem.findMany.mock.calls[0][0].where).toEqual({
                userId: 'user-1',
                OR: [{ seqNo: { in: [1001] } }, { shortId: { in: ['BBBBBB'] } }],
            });
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            expect(created.requestedCount).toBe(2);
            expect(created.scope).toBe('mastered');
            expect(created.questions.create.map((question: { errorItemId: string; sourceShortId: string }) => [question.errorItemId, question.sourceShortId]))
                .toEqual([['e2', 'BBBBBB'], ['e1', 'AAAAAA']]);
        });

        it('指定题号都找不到时返回 NO_SOURCE_ITEMS', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue([]);

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], scope: 'all', count: 1, difficulty: 'medium', questionIds: ['1001'],
            }));

            expect(response.status).toBe(400);
            expect((await response.json()).message).toBe('NO_SOURCE_ITEMS');
        });

        it('没有符合条件的错题时返回 NO_SOURCE_ITEMS', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue([]);

            const response = await CREATE(json('http://localhost/api/exams', 'POST', options));

            expect(response.status).toBe(400);
            expect((await response.json()).message).toBe('NO_SOURCE_ITEMS');
        });

        it('不能使用他人的错题本', async () => {
            mocks.subject.findMany.mockResolvedValue([]);

            const response = await CREATE(json('http://localhost/api/exams', 'POST', options));

            expect(response.status).toBe(400);
            expect(mocks.subject.findMany.mock.calls[0][0].where).toMatchObject({
                OR: [
                    { userId: 'user-1' },
                    { shares: { some: { memberId: 'user-1', status: 'active' } } },
                ],
            });
        });

        it('校验题量、范围与抽题规则', async () => {
            const tooMany = await CREATE(json('http://localhost/api/exams', 'POST', { ...options, count: 51 }));
            const badScope = await CREATE(json('http://localhost/api/exams', 'POST', { ...options, scope: 'some' }));
            const badRule = await CREATE(json('http://localhost/api/exams', 'POST', { ...options, pickRule: 'hardest' }));

            expect(tooMany.status).toBe(400);
            expect(badScope.status).toBe(400);
            expect(badRule.status).toBe(400);
        });

        it('原题直出模式：不调用 AI 与额度，题目创建即 ready，difficulty 可省略', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany
                .mockResolvedValueOnce([{ id: 'e1', shortId: 'AAAAAA', questionText: '原题', _count: { practiceRecords: 0 } }])
                .mockResolvedValueOnce([{
                    id: 'e1', shortId: 'AAAAAA',
                    questionText: '原题', answerText: '答', analysis: '析', figureSvg: '<svg/>',
                    figureImage: 'data:image/png;base64,QUJD', figureSource: 'image',
                    figureScale: 65, figureAlign: 'left', answerSpacePx: 240,
                }]);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 1, _count: { questions: 1 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], scope: 'all', count: 1, mode: 'original',
            }));

            expect(response.status).toBe(201);
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            expect(created.mode).toBe('original');
            expect(created.status).toBe('ready');
            expect(created.difficulty).toBe('original');
            expect(created.questions.create[0]).toMatchObject({
                questionText: '原题', answerText: '答', analysis: '析', figureSvg: '<svg/>',
                figureImage: 'data:image/png;base64,QUJD', figureSource: 'image',
                figureScale: 65, figureAlign: 'left', answerSpacePx: 240, status: 'ready',
            });
            expect(mocks.generateSimilarQuestion).not.toHaveBeenCalled();
        });

        it('原题直出：findMany 返回乱序时题目 order 仍按 sources 抽题顺序', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            // selectSourceItems 返回顺序：e3 先被抽中（练习次数最少）
            mocks.errorItem.findMany
                .mockResolvedValueOnce([
                    { id: 'e3', shortId: 'CCCCCC', questionText: '题3', _count: { practiceRecords: 0 } },
                    { id: 'e1', shortId: 'AAAAAA', questionText: '题1', _count: { practiceRecords: 5 } },
                ])
                // 第二次 findMany 返回乱序（数据库默认顺序可能与 sources 不同）
                .mockResolvedValueOnce([
                    { id: 'e1', shortId: 'AAAAAA', questionText: '题1', answerText: '答1', analysis: '析1', figureSvg: null, figureScale: 100, figureAlign: 'center', answerSpacePx: null },
                    { id: 'e3', shortId: 'CCCCCC', questionText: '题3', answerText: '答3', analysis: '析3', figureSvg: null, figureScale: 100, figureAlign: 'center', answerSpacePx: null },
                ]);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 2, _count: { questions: 2 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], scope: 'all', count: 2, mode: 'original',
            }));

            expect(response.status).toBe(201);
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            // order 应跟随 sources 顺序：e3 在前（练习次数少），e1 在后
            expect(created.questions.create.map((q: { errorItemId: string; order: number }) => [q.errorItemId, q.order]))
                .toEqual([['e3', 1], ['e1', 2]]);
        });

        it('原题直出模式排除无题干文字（含纯空白）的题目，全部被排除时返回 NO_SOURCE_ITEMS', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            // 只有无题干的题目
            mocks.errorItem.findMany.mockResolvedValue([
                { id: 'e1', shortId: 'AAAAAA', questionText: null, _count: { practiceRecords: 0 } },
                { id: 'e2', shortId: 'BBBBBB', questionText: '   ', _count: { practiceRecords: 0 } },
                { id: 'e3', shortId: 'CCCCCC', questionText: '', _count: { practiceRecords: 0 } },
            ]);

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], scope: 'all', count: 2, mode: 'original',
            }));

            expect(response.status).toBe(400);
            expect((await response.json()).message).toBe('NO_SOURCE_ITEMS');
        });

        it('generate 模式缺少 difficulty 时返回 400', async () => {
            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], scope: 'all', count: 1,
            }));

            expect(response.status).toBe(400);
        });

        it('传入未注册的选题来源 source 时返回校验错误', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                ...options, source: 'unknown-source',
            }));

            expect(response.status).toBe(400);
            const body = await response.json();
            expect(body.code).toBe('VALIDATION_ERROR');
            expect(body.details).toEqual([{ code: 'invalid_source', path: ['source'], message: 'Unknown exam source: unknown-source' }]);
            expect(mocks.examPaper.create).not.toHaveBeenCalled();
        });

        it('注册测试 provider 后组卷使用它选出的题，注销后不再可用', async () => {
            const { registerExamSourceProvider, unregisterExamSourceProvider } = await import('@/lib/exam/exam-sources');
            const selected = [
                { id: 'e9', shortId: 'ZZZZZZ', questionText: '题9', questionType: 'calculation', practiceCount: 0, inExam: false, difficultyStars: null, knowledgePoints: null, tags: [], lastAttempt: { result: null, isCorrect: null } },
            ];
            registerExamSourceProvider({
                key: 'test-bank',
                select: async (userId: string, selection: ExamSelection) => {
                    expect(userId).toBe('user-1');
                    expect(selection.count).toBe(1);
                    return selected;
                },
            });
            try {
                mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
                mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 1, _count: { questions: 1 } });

                const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                    subjectIds: ['s1'], scope: 'unmastered', count: 1, difficulty: 'hard', source: 'test-bank',
                }));

                expect(response.status).toBe(201);
                const created = mocks.examPaper.create.mock.calls[0][0].data;
                expect(created.questions.create.map((question: { errorItemId: string; sourceShortId: string }) => [question.errorItemId, question.sourceShortId]))
                    .toEqual([['e9', 'ZZZZZZ']]);
                // 测试 provider 不查错题库
                expect(mocks.errorItem.findMany).not.toHaveBeenCalled();
            } finally {
                unregisterExamSourceProvider('test-bank');
            }

            // 注销后再用该 source 应返回校验错误
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], scope: 'unmastered', count: 1, difficulty: 'hard', source: 'test-bank',
            }));
            expect(response.status).toBe(400);
        });

        const bankQuestion = {
            id: 'bq1', externalId: 'E1001', text: '题干', material: null, optionsJson: '{"A":"1"}',
            answer: '答', analysis: '析', questionType: 'calculation', figureSvg: null,
            knowledgePoints: '["轴对称"]', difficultyStars: 4, grade: 8, semester: '上',
        };

        it('真题库来源原题直出：按错题本学段/学科选题并复制题库快照', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学', stage: 'junior_high', subjectKey: 'math' }]);
            mocks.bankQuestion.findMany.mockResolvedValue([bankQuestion]);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 1, _count: { questions: 1 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], tagNames: ['轴对称'], scope: 'all', count: 1, mode: 'original', source: 'question-bank',
            }));

            expect(response.status).toBe(201);
            expect(mocks.bankQuestion.findMany.mock.calls[0][0].where).toMatchObject({
                OR: [{ stage: 'junior_high', subjectKey: 'math' }],
            });
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            expect(created.difficulty).toBe('original');
            expect(created.questions.create[0]).toMatchObject({
                order: 1, bankQuestionId: 'bq1', errorItemId: null, sourceShortId: 'E1001',
                questionText: '题干\nA. 1', answerText: '答', analysis: '析', status: 'ready', questionType: 'calculation',
            });
            // 真题库来源不查询错题库
            expect(mocks.errorItem.findMany).not.toHaveBeenCalled();
        });

        it('真题库来源举一反三：创建 pending 题并记录题库来源 ID', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学', stage: 'junior_high', subjectKey: 'math' }]);
            mocks.bankQuestion.findMany.mockResolvedValue([bankQuestion]);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 1, _count: { questions: 1 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], tagNames: ['轴对称'], scope: 'unmastered', count: 1, difficulty: 'hard', source: 'question-bank',
            }));

            expect(response.status).toBe(201);
            expect(mocks.bankQuestion.findMany.mock.calls[0][0].where).toMatchObject({ difficultyStars: { in: [4] } });
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            expect(created.questions.create[0]).toMatchObject({
                order: 1, bankQuestionId: 'bq1', errorItemId: null, sourceShortId: 'E1001', questionType: 'calculation',
            });
        });
    });

    it('GET 列表分页返回生成与录入进度', async () => {
        mocks.examPaper.count.mockResolvedValue(2);
        mocks.examPaper.findMany.mockResolvedValue([{
            id: 'p1',
            title: '测试',
            questions: [{ status: 'ready', _count: { practiceRecords: 2 } }, { status: 'failed', _count: { practiceRecords: 0 } }],
        }]);

        const data = await (await LIST(new Request('http://localhost/api/exams?page=2&pageSize=1'))).json();

        expect(data).toMatchObject({ total: 2, page: 2, pageSize: 1, totalPages: 2 });
        expect(data.items[0]).toMatchObject({ questionCount: 2, readyCount: 1, gradedCount: 1 });
        expect(data.items[0]).not.toHaveProperty('questions');
        // 分页参数透传为 skip/take，避免一次加载全部试卷
        expect(mocks.examPaper.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 1, take: 1 }));
    });

    it('GET 详情不能查看他人的试卷', async () => {
        mocks.examPaper.findUnique.mockResolvedValue({ id: 'p1', userId: 'other', status: 'ready', questions: [] });

        const response = await DETAIL(new Request('http://localhost'), params('p1'));

        expect(response.status).toBe(404);
    });

    it('GET 详情返回来源短 ID 与流水号', async () => {
        mocks.examPaper.findUnique.mockResolvedValue({
            id: 'p1',
            userId: 'user-1',
            status: 'ready',
            groupByType: false,
            questions: [{
                id: 'q1',
                order: 0,
                sourceShortId: 'AbC234',
                errorItem: { id: 'ei1', shortId: 'AbC234', seqNo: 42, questionType: null, subject: { name: '数学' } },
                practiceRecords: [],
            }],
        });

        const response = await DETAIL(new Request('http://localhost'), params('p1'));
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.questions[0].sourceSeqNo).toBe(42);
        expect(data.questions[0].sourceShortId).toBe('AbC234');
        expect(mocks.examPaper.findUnique).toHaveBeenCalledWith(expect.objectContaining({
            include: expect.objectContaining({
                questions: expect.objectContaining({
                    include: expect.objectContaining({
                        errorItem: expect.objectContaining({
                            select: expect.objectContaining({ shortId: true, seqNo: true }),
                        }),
                    }),
                }),
            }),
        }));
    });

    it('GET 详情返回题目小问边界与历次逐问结果', async () => {
        mocks.examPaper.findUnique.mockResolvedValue({
            id: 'p1',
            userId: 'user-1',
            status: 'ready',
            mode: 'original',
            groupByType: false,
            questions: [{
                id: 'q1',
                order: 0,
                sourceShortId: 'AbC234',
                questionText: '整题',
                answerText: '整题答案',
                figureScale: 100,
                figureAlign: 'center',
                score: 5,
                errorItem: {
                    id: 'ei1', shortId: 'AbC234', seqNo: 42, questionType: null,
                    subQuestions: JSON.stringify([
                        { index: 1, stem: '求 x', answer: 'x=1' },
                        { index: 2, stem: '求 y', answer: 'y=2' },
                    ]),
                    subject: { name: '数学' },
                },
                practiceRecords: [{
                    id: 'a1', result: 'wrong', createdAt: '2026-10-18T04:00:00.000Z',
                    subResults: JSON.stringify([
                        { index: 1, result: 'correct', score: 2, wrongAnswerText: null, mistakeAnalysis: null },
                        { index: 2, result: 'wrong', score: 1, wrongAnswerText: null, mistakeAnalysis: '符号写反' },
                    ]),
                    score: 3,
                }],
            }],
        });

        const response = await DETAIL(new Request('http://localhost'), params('p1'));
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.questions[0].subQuestions).toEqual([
            { index: 1, stem: '求 x', answer: 'x=1' },
            { index: 2, stem: '求 y', answer: 'y=2' },
        ]);
        expect(data.questions[0].attempts[0]).toMatchObject({ result: 'wrong', score: 3 });
        expect(data.questions[0].attempts[0].subResults).toContain('"index":2');
    });

    it('DELETE 只删除自己的试卷', async () => {
        mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });

        const response = await DELETE(new Request('http://localhost'), params('p1'));

        expect(response.status).toBe(200);
        expect(mocks.examPaper.delete).toHaveBeenCalledWith({ where: { id: 'p1' } });
    });

    describe('PATCH 保存试卷题目配图比例与显示位置', () => {
        it('单题保存配图比例与位置时只更新指定试卷题目', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 1 });

            const response = await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', figureScale: 65, figureAlign: 'left' }), params('p1'));

            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ questionId: 'q1', figureScale: 65, figureAlign: 'left' });
            expect(mocks.examQuestion.updateMany).toHaveBeenCalledWith({
                where: { id: 'q1', paperId: 'p1' },
                data: { figureScale: 65, figureAlign: 'left' },
            });
        });

        it('统一调整配图比例或位置时更新该试卷全部题目', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 3 });

            const scaleResponse = await UPDATE_SCALE(json('http://localhost', 'PATCH', { figureScale: 120 }), params('p1'));
            expect(scaleResponse.status).toBe(200);
            expect(await scaleResponse.json()).toEqual({ figureScale: 120 });
            expect(mocks.examQuestion.updateMany).toHaveBeenCalledWith({
                where: { paperId: 'p1' },
                data: { figureScale: 120 },
            });

            const alignResponse = await UPDATE_SCALE(json('http://localhost', 'PATCH', { figureAlign: 'right' }), params('p1'));
            expect(alignResponse.status).toBe(200);
            expect(await alignResponse.json()).toEqual({ figureAlign: 'right' });
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith({
                where: { paperId: 'p1' },
                data: { figureAlign: 'right' },
            });
        });

        it('切换单题配图来源为原图或 AI 重绘', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 1 });

            const imageResponse = await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', figureSource: 'image' }), params('p1'));
            expect(imageResponse.status).toBe(200);
            expect(await imageResponse.json()).toEqual({ questionId: 'q1', figureSource: 'image' });
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith({ where: { id: 'q1', paperId: 'p1' }, data: { figureSource: 'image' } });

            const svgResponse = await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', figureSource: 'svg' }), params('p1'));
            expect(svgResponse.status).toBe(200);
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith({ where: { id: 'q1', paperId: 'p1' }, data: { figureSource: 'svg' } });

            const uploadResponse = await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', figureSource: 'upload' }), params('p1'));
            expect(uploadResponse.status).toBe(200);
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith({ where: { id: 'q1', paperId: 'p1' }, data: { figureSource: 'upload' } });

            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', figureSource: 'png' }), params('p1'))).status).toBe(400);
        });

        it('保存与清除单题留白，统一清除时更新整卷', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 1 });

            const saveResponse = await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', answerSpacePx: 240 }), params('p1'));
            expect(saveResponse.status).toBe(200);
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith({ where: { id: 'q1', paperId: 'p1' }, data: { answerSpacePx: 240 } });

            const resetResponse = await UPDATE_SCALE(json('http://localhost', 'PATCH', { answerSpacePx: null }), params('p1'));
            expect(resetResponse.status).toBe(200);
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith({ where: { paperId: 'p1' }, data: { answerSpacePx: null } });

            for (const answerSpacePx of [-1, 601, 50.5, '120']) {
                expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', answerSpacePx }), params('p1'))).status).toBe(400);
            }
        });

        it('校验比例范围、显示位置、试卷归属与题目归属', async () => {
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', {}), params('p1'))).status).toBe(400);
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { figureScale: 9 }), params('p1'))).status).toBe(400);
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { figureScale: 201 }), params('p1'))).status).toBe(400);
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { figureAlign: 'top' }), params('p1'))).status).toBe(400);

            mocks.examPaper.findUnique.mockResolvedValueOnce({ userId: 'other' });
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { figureScale: 80 }), params('p1'))).status).toBe(404);

            mocks.examPaper.findUnique.mockResolvedValueOnce({ userId: 'user-1' });
            mocks.examQuestion.updateMany.mockResolvedValueOnce({ count: 0 });
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q-other', figureScale: 80 }), params('p1'))).status).toBe(404);
        });
    });

    describe('PATCH 保存试卷题目打印定位区域', () => {
        const fragments = [
            { page: 1, x: 0.1, y: 0.2, w: 0.8, h: 0.3 },
            { page: 2, x: 0.1, y: 0, w: 0.8, h: 0.2 },
        ];

        it('按题写入归一化坐标 JSON，未命中的题不计数', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });
            mocks.examQuestion.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

            const response = await UPDATE_SCALE(json('http://localhost', 'PATCH', {
                printRegions: [
                    { questionId: 'q1', fragments },
                    { questionId: 'q-other', fragments },
                ],
            }), params('p1'));

            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ updated: 1 });
            expect(mocks.transaction).toHaveBeenCalledTimes(1);
            expect(Array.isArray(mocks.transaction.mock.calls[0][0])).toBe(true);
            expect(mocks.transaction.mock.calls[0][0]).toHaveLength(2);
            expect(mocks.examQuestion.updateMany).toHaveBeenNthCalledWith(1, {
                where: { id: 'q1', paperId: 'p1' },
                data: { printRegions: JSON.stringify(fragments) },
            });
        });

        it('校验页号、坐标范围、片段数量与试卷归属', async () => {
            for (const fragments of [
                [],
                [{ page: 0, x: 0.1, y: 0.1, w: 0.5, h: 0.5 }],
                [{ page: 1, x: 1.2, y: 0.1, w: 0.5, h: 0.5 }],
                [{ page: 1, x: 0.1, y: 0.1, w: 0, h: 0.5 }],
            ]) {
                expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', {
                    printRegions: [{ questionId: 'q1', fragments }],
                }), params('p1'))).status).toBe(400);
            }
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { printRegions: [] }), params('p1'))).status).toBe(400);

            mocks.examPaper.findUnique.mockResolvedValueOnce({ userId: 'other' });
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', {
                printRegions: [{ questionId: 'q1', fragments }],
            }), params('p1'))).status).toBe(404);
        });
    });

    describe('PATCH 保存试卷题目分值', () => {
        it('设置、批量统一与清空单题分值', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 1 });

            const single = await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', score: 2.5 }), params('p1'));
            expect(single.status).toBe(200);
            expect(await single.json()).toEqual({ questionId: 'q1', score: 2.5 });
            expect(mocks.examQuestion.updateMany).toHaveBeenCalledWith({
                where: { id: 'q1', paperId: 'p1' },
                data: { score: 2.5 },
            });

            mocks.examQuestion.updateMany.mockResolvedValue({ count: 3 });
            const uniform = await UPDATE_SCALE(json('http://localhost', 'PATCH', { score: 4 }), params('p1'));
            expect(uniform.status).toBe(200);
            expect(await uniform.json()).toEqual({ score: 4 });
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith({
                where: { paperId: 'p1' },
                data: { score: 4 },
            });

            mocks.examQuestion.updateMany.mockResolvedValue({ count: 1 });
            const clear = await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', score: null }), params('p1'));
            expect(clear.status).toBe(200);
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith({
                where: { id: 'q1', paperId: 'p1' },
                data: { score: null },
            });

            // 统一清空整卷分值
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 3 });
            const clearAll = await UPDATE_SCALE(json('http://localhost', 'PATCH', { score: null }), params('p1'));
            expect(clearAll.status).toBe(200);
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith({
                where: { paperId: 'p1' },
                data: { score: null },
            });
        });

        it('校验分值范围、小数位、必填与归属', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });

            // 缺少 score
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', {}), params('p1'))).status).toBe(400);
            // 越界与非法小数位
            for (const score of [0, -1, 1000.1, 2.55, 0.15, '2.5']) {
                expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q1', score }), params('p1'))).status).toBe(400);
            }

            // 他人的试卷
            mocks.examPaper.findUnique.mockResolvedValueOnce({ userId: 'other' });
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { score: 2 }), params('p1'))).status).toBe(404);

            // 题目不属于该试卷
            mocks.examPaper.findUnique.mockResolvedValueOnce({ userId: 'user-1' });
            mocks.examQuestion.updateMany.mockResolvedValueOnce({ count: 0 });
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { questionId: 'q-other', score: 2 }), params('p1'))).status).toBe(404);
        });
    });

    describe('PATCH 按题型分大题开关', () => {
        it('开启与关闭 groupByType，与配图、分值更新互不影响', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });
            mocks.examPaper.update.mockResolvedValue({});

            const on = await UPDATE_SCALE(json('http://localhost', 'PATCH', { groupByType: true }), params('p1'));
            expect(on.status).toBe(200);
            expect(await on.json()).toEqual({ groupByType: true });
            expect(mocks.examPaper.update).toHaveBeenCalledWith({
                where: { id: 'p1' },
                data: { groupByType: true },
            });

            const off = await UPDATE_SCALE(json('http://localhost', 'PATCH', { groupByType: false }), params('p1'));
            expect(off.status).toBe(200);
            expect(mocks.examPaper.update).toHaveBeenLastCalledWith({
                where: { id: 'p1' },
                data: { groupByType: false },
            });
            // 不触碰题目表
            expect(mocks.examQuestion.updateMany).not.toHaveBeenCalled();
        });

        it('校验类型与归属：非布尔、多余字段与他人试卷', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });

            for (const body of [{ groupByType: 'true' }, { groupByType: 1 }, {}, { groupByType: true, score: 2 }]) {
                expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', body), params('p1'))).status).toBe(400);
            }
            expect(mocks.examPaper.update).not.toHaveBeenCalled();

            mocks.examPaper.findUnique.mockResolvedValueOnce({ userId: 'other' });
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { groupByType: true }), params('p1'))).status).toBe(404);
            expect(mocks.examPaper.update).not.toHaveBeenCalled();
        });

        it('支持修改试卷名称（去除首尾空白、拒绝空标题与超长标题、校验归属）', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });
            mocks.examPaper.update.mockResolvedValue({});

            const ok = await UPDATE_SCALE(json('http://localhost', 'PATCH', { title: '  期中数学巩固卷  ' }), params('p1'));
            expect(ok.status).toBe(200);
            expect(await ok.json()).toEqual({ title: '期中数学巩固卷' });
            expect(mocks.examPaper.update).toHaveBeenCalledWith({
                where: { id: 'p1' },
                data: { title: '期中数学巩固卷' },
            });

            mocks.examPaper.update.mockClear();
            for (const body of [{ title: '   ' }, { title: '' }, { title: 'a'.repeat(101) }, { title: '新卷', score: 2 }]) {
                expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', body), params('p1'))).status).toBe(400);
            }
            expect(mocks.examPaper.update).not.toHaveBeenCalled();

            mocks.examPaper.findUnique.mockResolvedValueOnce({ userId: 'other' });
            expect((await UPDATE_SCALE(json('http://localhost', 'PATCH', { title: '他人试卷' }), params('p1'))).status).toBe(404);
            expect(mocks.examPaper.update).not.toHaveBeenCalled();
        });
    });

    describe('创建试卷时快照题型', () => {
        const options = { subjectIds: ['s1'], scope: 'all' as const, count: 2 };

        it('generate 模式创建题目时快照来源错题题型', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue([
                { id: 'e1', shortId: 'AAAAAA', questionType: 'single_choice', _count: { practiceRecords: 0, examQuestions: 0 } },
                { id: 'e2', shortId: 'BBBBBB', questionType: null, _count: { practiceRecords: 1, examQuestions: 0 } },
            ]);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 2, _count: { questions: 2 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', { ...options, difficulty: 'medium' }));
            expect(response.status).toBe(201);
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            expect(created.questions.create.map((question: { questionType: string | null }) => question.questionType)).toEqual(['single_choice', null]);
        });

        it('原题直出模式从原题快照题型', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany
                .mockResolvedValueOnce([
                    { id: 'e1', shortId: 'AAAAAA', questionText: '题1', _count: { practiceRecords: 0, examQuestions: 0 } },
                ])
                .mockResolvedValueOnce([
                    { id: 'e1', shortId: 'AAAAAA', questionText: '题1', answerText: null, analysis: null, figureSvg: null, figureScale: 100, figureAlign: 'center', answerSpacePx: null, questionType: 'fill_blank' },
                ]);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 1, _count: { questions: 1 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', { ...options, count: 1, mode: 'original' }));
            expect(response.status).toBe(201);
            const created = mocks.examPaper.create.mock.calls[0][0].data;
            expect(created.questions.create[0].questionType).toBe('fill_blank');
        });
    });

    describe('POST 录入结果', () => {
        const paper = {
            userId: 'user-1',
            difficulty: 'medium',
            questions: [
                { id: 'q1', errorItemId: 'e1', questionText: '题1', answerText: 'A', analysis: '解1', errorItem: { subject: { name: '数学' } } },
                { id: 'q2', errorItemId: 'e2', questionText: '题2', answerText: 'B', analysis: '解2', errorItem: { subject: { name: '数学' } } },
                { id: 'q3', errorItemId: 'e3', questionText: '题3', answerText: 'C', analysis: '解3', errorItem: null },
                { id: 'q4', errorItemId: null, questionText: '题4', answerText: 'D', analysis: '解4', errorItem: null },
            ],
        };

        it('每次录入为每题新增一条举一反三记录并触发重新评估', async () => {
            mocks.examPaper.findUnique.mockResolvedValue(paper);

            const response = await RESULTS(json('http://localhost', 'POST', {
                takenAt: '2026-10-18T04:00:00.000Z',
                results: [
                    { questionId: 'q1', result: 'correct' },
                    { questionId: 'q2', result: 'not_attempted' },
                    { questionId: 'q3', result: null },
                    { questionId: 'q4', result: 'wrong' },
                ],
            }), params('p1'));

            expect(response.status).toBe(200);
            expect(mocks.tx.practiceRecord.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    userId: 'user-1',
                    errorItemId: 'e1',
                    examQuestionId: 'q1',
                    source: 'exam',
                    result: 'correct',
                    isCorrect: true,
                    difficulty: 'medium',
                    subject: '数学',
                    questionText: '题1',
                    createdAt: new Date('2026-10-18T04:00:00.000Z'),
                }),
            });
            expect(mocks.tx.practiceRecord.create).toHaveBeenCalledWith({
                data: expect.objectContaining({ examQuestionId: 'q2', result: 'not_attempted', isCorrect: false }),
            });
            // 未选择结果、原题已删除的题目不写记录，已有记录不被修改或删除
            expect(mocks.tx.practiceRecord.create).toHaveBeenCalledTimes(2);
            expect(mocks.tx.practiceRecord.update).not.toHaveBeenCalled();
            expect(mocks.tx.practiceRecord.delete).not.toHaveBeenCalled();
            expect(mocks.tx.examPaper.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { resultsRecordedAt: expect.any(Date) } });
            expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith(['e1', 'e2']);
        });

        it('原题直出按已保存的小问逐问记录，整题结果与得分汇总', async () => {
            const subPaper = {
                ...paper,
                mode: 'original',
                questions: [{
                    id: 'q1', errorItemId: 'e1', questionText: '整题', answerText: '整题答案', analysis: '整题解析', figureSvg: null,
                    errorItem: {
                        subQuestions: JSON.stringify([
                            { index: 1, stem: '求 x', answer: 'x=1' },
                            { index: 2, stem: '求 y', answer: 'y=2' },
                        ]),
                        subject: { name: '数学' },
                    },
                }],
            };
            mocks.examPaper.findUnique.mockResolvedValue(subPaper);

            const response = await RESULTS(json('http://localhost', 'POST', {
                takenAt: '2026-10-18T04:00:00.000Z',
                results: [{
                    questionId: 'q1',
                    subResults: [
                        { index: 1, result: 'correct', score: 2 },
                        { index: 2, result: 'wrong', score: 1, mistakeAnalysis: '符号写反' },
                    ],
                }],
            }), params('p1'));

            expect(response.status).toBe(200);
            const data = mocks.tx.practiceRecord.create.mock.calls[0][0].data;
            expect(data).toMatchObject({ result: 'wrong', isCorrect: false, score: 3, source: 'exam' });
            expect(JSON.parse(data.subResults)).toEqual([
                { index: 1, result: 'correct', score: 2, wrongAnswerText: null, mistakeAnalysis: null },
                { index: 2, result: 'wrong', score: 1, wrongAnswerText: null, mistakeAnalysis: '符号写反' },
            ]);
            expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith(['e1']);
        });

        it('逐问结果与题目小问边界不一致时返回 400', async () => {
            const subPaper = {
                ...paper,
                mode: 'original',
                questions: [{
                    id: 'q1', errorItemId: 'e1', questionText: '整题', answerText: '整题答案', analysis: '整题解析', figureSvg: null,
                    errorItem: {
                        subQuestions: JSON.stringify([
                            { index: 1, stem: '求 x', answer: 'x=1' },
                            { index: 2, stem: '求 y', answer: 'y=2' },
                        ]),
                        subject: { name: '数学' },
                    },
                }],
            };
            mocks.examPaper.findUnique.mockResolvedValue(subPaper);

            const response = await RESULTS(json('http://localhost', 'POST', {
                results: [{ questionId: 'q1', subResults: [{ index: 1, result: 'correct' }] }],
            }), params('p1'));

            expect(response.status).toBe(400);
            expect(mocks.tx.practiceRecord.create).not.toHaveBeenCalled();
        });

        it('举一反三题目按生成文字拆分小问后逐问记录', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({
                ...paper,
                mode: 'generate',
                questions: [{
                    id: 'q1', errorItemId: 'e1',
                    questionText: '（1）求 x 的值\n（2）求 y 的值',
                    answerText: '（1）x = 1\n（2）y = 2',
                    analysis: '解析', figureSvg: null, errorItem: { subQuestions: null, subject: { name: '数学' } },
                }],
            });

            const response = await RESULTS(json('http://localhost', 'POST', {
                results: [{
                    questionId: 'q1',
                    subResults: [
                        { index: 1, result: 'correct' },
                        { index: 2, result: 'not_attempted' },
                    ],
                }],
            }), params('p1'));

            expect(response.status).toBe(200);
            const data = mocks.tx.practiceRecord.create.mock.calls[0][0].data;
            expect(data).toMatchObject({ result: 'wrong', isCorrect: false });
            expect(JSON.parse(data.subResults).map((item: { result: string }) => item.result)).toEqual(['correct', 'not_attempted']);
        });

        it('同一题再次录入会追加新记录', async () => {
            mocks.examPaper.findUnique.mockResolvedValue(paper);

            await RESULTS(json('http://localhost', 'POST', { takenAt: '2026-10-18T04:00:00.000Z', results: [{ questionId: 'q1', result: 'wrong' }] }), params('p1'));
            await RESULTS(json('http://localhost', 'POST', { takenAt: '2026-10-19T04:00:00.000Z', results: [{ questionId: 'q1', result: 'correct' }] }), params('p1'));

            expect(mocks.tx.practiceRecord.create).toHaveBeenCalledTimes(2);
            expect(mocks.tx.practiceRecord.create.mock.calls.map(([arg]) => [arg.data.examQuestionId, arg.data.result])).toEqual([['q1', 'wrong'], ['q1', 'correct']]);
        });

        it('他人的试卷返回 404', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ ...paper, userId: 'other' });

            const response = await RESULTS(json('http://localhost', 'POST', { results: [{ questionId: 'q1', result: 'correct' }] }), params('p1'));

            expect(response.status).toBe(404);
            expect(mocks.transaction).not.toHaveBeenCalled();
        });
    });

    describe('POST 单题重新生成', () => {
        const questionParams = (id: string, questionId: string) => ({ params: Promise.resolve({ id, questionId }) });
        const regenerate = (body: object) => REGENERATE(json('http://localhost', 'POST', body), questionParams('p1', 'q1'));        const question = (practiceCount: number) => ({
            paperId: 'p1',
            status: 'ready',
            questionText: '旧题',
            paper: { userId: 'user-1', title: '试卷', difficulty: 'hard' },
            errorItem: {
                questionText: '原题', knowledgePoints: null, gradeSemester: '初二上', figureSvg: null, figureImage: null,
                tags: [{ name: '函数' }], subject: { name: '数学', stage: 'junior_high', subjectKey: 'math' },
            },
            _count: { practiceRecords: practiceCount },
        });
        const regenerated = { status: 'ready', questionText: '新题', answerText: '新答', analysis: '新析', figureSvg: null, error: null };

        it('未录入结果时重新生成题目和解答，并刷新试卷状态', async () => {
            mocks.examQuestion.findUnique
                .mockResolvedValueOnce(question(0))
                .mockResolvedValueOnce(question(0))
                .mockResolvedValueOnce(regenerated);
            mocks.generateSimilarQuestion.mockResolvedValue({ questionText: '新题', answerText: '新答', analysis: '新析' });
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 1 });
            mocks.examQuestion.findMany.mockResolvedValue([{ status: 'ready' }, { status: 'ready' }]);

            const response = await regenerate({ mode: 'question', language: 'zh' });

            expect(response.status).toBe(200);
            expect(await response.json()).toEqual(regenerated);
            expect(mocks.generateSimilarQuestion).toHaveBeenCalledWith('原题', ['函数'], 'zh', 'hard', '初二上', null, null);
            expect(mocks.examQuestion.updateMany).toHaveBeenCalledWith({
                where: { id: 'q1', practiceRecords: { none: {} } },
                data: { mode: 'generate', difficulty: 'hard', status: 'ready', questionText: '新题', answerText: '新答', analysis: '新析', figureSvg: null, figureImage: null, figureUploadImage: undefined, figureSource: 'none', printRegions: null, qrMarkers: null, error: null },
            });
            expect(mocks.examPaper.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { status: 'ready' } });
        });

        it('已录入结果时不能重新生成题目', async () => {
            mocks.examQuestion.findUnique.mockResolvedValueOnce(question(1));

            const response = await regenerate({ mode: 'question' });

            expect(response.status).toBe(409);
            expect((await response.json()).message).toBe('HAS_RESULTS');
            expect(mocks.generateSimilarQuestion).not.toHaveBeenCalled();
        });

        it('生成期间录入了结果时不覆盖题目', async () => {
            mocks.examQuestion.findUnique
                .mockResolvedValueOnce(question(0))
                .mockResolvedValueOnce(question(0));
            mocks.generateSimilarQuestion.mockResolvedValue({ questionText: '新题', answerText: '新答', analysis: '新析' });
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 0 });

            const response = await regenerate({ mode: 'question' });

            expect(response.status).toBe(409);
            expect(mocks.examPaper.update).not.toHaveBeenCalled();
        });

        it('已录入结果时可重新生成解答，并同步录入记录的解答快照', async () => {
            mocks.examQuestion.findUnique
                .mockResolvedValueOnce(question(2))
                .mockResolvedValueOnce(question(2))
                .mockResolvedValueOnce({ ...regenerated, questionText: '旧题' });
            mocks.reanswerQuestion.mockResolvedValue({ answerText: '新答', analysis: '新析' });

            const response = await regenerate({ mode: 'answer', language: 'en' });

            expect(response.status).toBe(200);
            expect(mocks.reanswerQuestion).toHaveBeenCalledWith(
                '旧题', 'en', expect.any(String), undefined, '初二上', undefined,
                { customQuestionTypes: [], questionType: null },
            );
            const data = { answerText: '新答', analysis: '新析' };
            expect(mocks.examQuestion.update).toHaveBeenCalledWith({ where: { id: 'q1' }, data });
            expect(mocks.practiceRecord.updateMany).toHaveBeenCalledWith({ where: { examQuestionId: 'q1' }, data });
            expect(mocks.generateSimilarQuestion).not.toHaveBeenCalled();
        });

        it('原题已删除时不能重新生成题目', async () => {
            mocks.examQuestion.findUnique.mockResolvedValueOnce({ ...question(0), errorItem: null });

            const response = await regenerate({ mode: 'question' });

            expect(response.status).toBe(400);
            expect((await response.json()).message).toBe('SOURCE_DELETED');
        });

        it('生成中的题目不能重新生成', async () => {
            mocks.examQuestion.findUnique.mockResolvedValueOnce({ ...question(0), status: 'pending' });

            expect((await regenerate({ mode: 'answer' })).status).toBe(409);
        });

        it('不能操作他人试卷或其他试卷的题目', async () => {
            mocks.examQuestion.findUnique.mockResolvedValueOnce({ ...question(0), paper: { ...question(0).paper, userId: 'other' } });
            expect((await regenerate({ mode: 'answer' })).status).toBe(404);

            mocks.examQuestion.findUnique.mockResolvedValueOnce({ ...question(0), paperId: 'p2' });
            expect((await regenerate({ mode: 'answer' })).status).toBe(404);
            expect(mocks.reanswerQuestion).not.toHaveBeenCalled();
        });

        it('校验重新生成方式', async () => {
            expect((await regenerate({ mode: 'all' })).status).toBe(400);
            expect(mocks.examQuestion.findUnique).not.toHaveBeenCalled();
        });

        it('原题直出试卷支持单题按指定难度替换为变式，也支持变式题 0 额度恢复原题', async () => {
            const consumeAiQuota = (await import('@/lib/ai-quota')).consumeAiQuota as ReturnType<typeof vi.fn>;
            const originalQuestion = {
                ...question(0),
                mode: 'original',
                difficulty: null,
                paper: { userId: 'user-1', title: '试卷', difficulty: 'original', mode: 'original' },
                errorItem: {
                    ...question(0).errorItem,
                    answerText: '原答',
                    analysis: '原析',
                    figureImage: null,
                    figureUploadImage: null,
                    figureSource: 'svg',
                    figureScale: 100,
                    figureAlign: 'center',
                    answerSpacePx: null,
                    questionType: 'calculation',
                },
            };
            mocks.examQuestion.findUnique
                .mockResolvedValueOnce(originalQuestion)
                .mockResolvedValueOnce(originalQuestion)
                .mockResolvedValueOnce({ ...regenerated, mode: 'generate', difficulty: 'hard' });
            mocks.generateSimilarQuestion.mockResolvedValueOnce({ questionText: '变式新题', answerText: '新答', analysis: '新析' });
            mocks.examQuestion.updateMany.mockResolvedValueOnce({ count: 1 });
            mocks.examQuestion.findMany.mockResolvedValueOnce([{ status: 'ready' }]);

            const toVariant = await regenerate({ mode: 'question', difficulty: 'hard', language: 'zh' });
            expect(toVariant.status).toBe(200);
            expect(await toVariant.json()).toMatchObject({ mode: 'generate', difficulty: 'hard' });
            expect(mocks.generateSimilarQuestion).toHaveBeenCalledWith(
                '原题',
                ['函数'],
                'zh',
                'hard',
                '初二上',
                null,
                'calculation',
            );
            expect(consumeAiQuota).toHaveBeenCalledTimes(1);

            // 恢复原题：不消耗 AI 额度，不调用 AI，直接从来源错题重新快照
            consumeAiQuota.mockClear();
            mocks.generateSimilarQuestion.mockClear();
            const variantQuestion = { ...originalQuestion, mode: 'generate', difficulty: 'hard' };
            mocks.examQuestion.findUnique
                .mockResolvedValueOnce(variantQuestion)
                .mockResolvedValueOnce(variantQuestion)
                .mockResolvedValueOnce({ ...regenerated, mode: 'original', difficulty: null, questionText: '原题' });
            mocks.examQuestion.updateMany.mockResolvedValueOnce({ count: 1 });
            mocks.examQuestion.findMany.mockResolvedValueOnce([{ status: 'ready' }]);

            const toOriginal = await regenerate({ mode: 'original', language: 'zh' });
            expect(toOriginal.status).toBe(200);
            expect(await toOriginal.json()).toMatchObject({ mode: 'original', difficulty: null, questionText: '原题' });
            expect(consumeAiQuota).not.toHaveBeenCalled();
            expect(mocks.generateSimilarQuestion).not.toHaveBeenCalled();
            expect(mocks.examQuestion.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
                data: expect.objectContaining({ mode: 'original', difficulty: null, questionText: '原题', answerText: '原答' }),
            }));
        });

        it('同一题目并发重新生成时第二次返回 409，只扣一次额度、只调一次 AI', async () => {
            const consumeAiQuota = (await import('@/lib/ai-quota')).consumeAiQuota as ReturnType<typeof vi.fn>;
            let release!: () => void;
            const gate = new Promise<void>((resolve) => { release = resolve; });
            mocks.generateSimilarQuestion.mockImplementation(() => gate.then(() => ({ questionText: '新题', answerText: '新答', analysis: '新析' })));
            mocks.examQuestion.findUnique
                .mockResolvedValueOnce(question(0))
                .mockResolvedValueOnce(question(0))
                .mockResolvedValueOnce(question(0))
                .mockResolvedValueOnce(regenerated);
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 1 });
            mocks.examQuestion.findMany.mockResolvedValue([{ status: 'ready' }]);

            const first = regenerate({ mode: 'question', language: 'zh' });
            // 让第一次请求先完成 reserve + quota 检查
            await new Promise((resolve) => setTimeout(resolve, 0));

            const second = await regenerate({ mode: 'question', language: 'zh' });
            expect(second.status).toBe(409);
            const body = await second.json() as { code?: string };
            expect(body.code).toBe('TASK_ALREADY_RUNNING');
            expect(mocks.generateSimilarQuestion).toHaveBeenCalledTimes(1);
            expect(consumeAiQuota).toHaveBeenCalledTimes(1);

            release();
            await first;
        });

        it('校验失败时 cancel 预占，不留下 running 任务；额度充足后可再次发起', async () => {
            // 已录入结果：reserve 成功但校验失败，handle 应被 cancel
            mocks.examQuestion.findUnique.mockResolvedValueOnce(question(1));
            const failed = await regenerate({ mode: 'question' });
            expect(failed.status).toBe(409);
            expect((await failed.json()).message).toBe('HAS_RESULTS');

            // 第二次额度充足，能成功发起
            mocks.examQuestion.findUnique
                .mockResolvedValueOnce(question(0))
                .mockResolvedValueOnce(question(0))
                .mockResolvedValueOnce(regenerated);
            mocks.generateSimilarQuestion.mockResolvedValue({ questionText: '新题', answerText: '新答', analysis: '新析' });
            mocks.examQuestion.updateMany.mockResolvedValue({ count: 1 });
            mocks.examQuestion.findMany.mockResolvedValue([{ status: 'ready' }]);
            expect((await regenerate({ mode: 'question', language: 'zh' })).status).toBe(200);
        });

        it('归属、状态或模式校验失败时不扣减 AI 额度', async () => {
            const consumeAiQuota = (await import('@/lib/ai-quota')).consumeAiQuota as ReturnType<typeof vi.fn>;
            for (const [body, invalidQuestion] of [
                [{ mode: 'question' }, { ...question(0), paper: { ...question(0).paper, userId: 'other' } }],
                [{ mode: 'question' }, question(1)],
                [{ mode: 'original' }, { ...question(0), errorItem: { ...question(0).errorItem, questionText: '' } }],
                [{ mode: 'question' }, { ...question(0), errorItem: null }],
                [{ mode: 'answer' }, { ...question(0), status: 'failed' }],
            ] as const) {
                mocks.examQuestion.findUnique.mockResolvedValueOnce(invalidQuestion);
                const response = await regenerate(body as object);
                expect(response.status).not.toBe(200);
            }
            expect(consumeAiQuota).not.toHaveBeenCalled();
        });
    });

    describe('generateExamPaper', () => {
        it('逐题生成举一反三题目并汇总试卷状态', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ difficulty: 'hard', questions: [{ id: 'q1' }, { id: 'q2' }] });
            mocks.examQuestion.findUnique
                .mockResolvedValueOnce({ errorItem: { questionText: '原题1', knowledgePoints: null, gradeSemester: null, figureImage: 'data:image/png;base64,QUJD', tags: [{ name: '函数' }] } })
                .mockResolvedValueOnce({ errorItem: null });
            mocks.generateSimilarQuestion.mockResolvedValue({ questionText: '新题', answerText: '答', analysis: '析' });
            mocks.examQuestion.findMany.mockResolvedValue([{ status: 'ready' }, { status: 'failed' }]);

            await generateExamPaper('p1', 'zh');

            expect(mocks.generateSimilarQuestion).toHaveBeenCalledWith('原题1', ['函数'], 'zh', 'hard', null, undefined, null);
            expect(mocks.examQuestion.update).toHaveBeenCalledWith({
                where: { id: 'q1' },
                data: { status: 'ready', questionText: '新题', answerText: '答', analysis: '析', figureSvg: null, figureImage: 'data:image/png;base64,QUJD', figureUploadImage: undefined, figureSource: 'none', error: null },
            });
            expect(mocks.examQuestion.update).toHaveBeenCalledWith({ where: { id: 'q2' }, data: { status: 'failed', error: 'SOURCE_DELETED' } });
            expect(mocks.examPaper.update).toHaveBeenLastCalledWith({ where: { id: 'p1' }, data: { status: 'partial' } });
        });

        it('单选题来源按单选题生成，并把卷面题型更新为实际生成题型', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ difficulty: 'medium', questions: [{ id: 'q1' }] });
            mocks.examQuestion.findUnique.mockResolvedValueOnce({
                errorItem: {
                    questionText: '求方程的解。\nA. 2\nB. 4',
                    knowledgePoints: null,
                    gradeSemester: '初二上',
                    figureImage: null,
                    figureUploadImage: null,
                    figureSource: 'svg',
                    questionType: 'single_choice',
                    tags: [{ name: '一元二次方程' }],
                },
            });
            mocks.generateSimilarQuestion.mockResolvedValue({
                questionText: '求新方程的解。\nA. 3\nB. 5\nC. 7\nD. 9',
                answerText: 'B. 5',
                analysis: '代入检验',
            });
            mocks.examQuestion.findMany.mockResolvedValue([{ status: 'ready' }]);

            await generateExamPaper('p1', 'zh');

            expect(mocks.generateSimilarQuestion).toHaveBeenCalledWith(
                '求方程的解。\nA. 2\nB. 4',
                ['一元二次方程'],
                'zh',
                'medium',
                '初二上',
                undefined,
                'single_choice',
            );
            expect(mocks.examQuestion.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { id: 'q1' },
                data: expect.objectContaining({
                    status: 'ready',
                    questionType: 'single_choice',
                    questionText: '求新方程的解。\nA. 3\nB. 5\nC. 7\nD. 9',
                }),
            }));
        });

        it('真题库来源按题库题目生成变式，题库题目删除时标记来源缺失', async () => {
            mocks.examPaper.findUnique.mockResolvedValue({ difficulty: 'hard', questions: [{ id: 'q1' }, { id: 'q2' }] });
            mocks.examQuestion.findUnique
                .mockResolvedValueOnce({ bankQuestionId: 'bq1', errorItem: null })
                .mockResolvedValueOnce({ bankQuestionId: 'bq-deleted', errorItem: null });
            mocks.bankQuestion.findUnique
                .mockResolvedValueOnce({
                    text: '题库题', material: '材料', optionsJson: '{"A":"1"}', knowledgePoints: '["勾股定理"]',
                    grade: 8, semester: '上', figureSvg: '<svg></svg>',
                })
                .mockResolvedValueOnce(null);
            mocks.generateSimilarQuestion.mockResolvedValue({ questionText: '新题', answerText: '答', analysis: '析' });
            mocks.examQuestion.findMany.mockResolvedValue([{ status: 'ready' }, { status: 'failed' }]);

            await generateExamPaper('p1', 'zh');

            expect(mocks.generateSimilarQuestion).toHaveBeenCalledWith('材料\n题库题\nA. 1', ['勾股定理'], 'zh', 'hard', '初二上', '<svg></svg>', null);
            expect(mocks.examQuestion.update).toHaveBeenCalledWith({
                where: { id: 'q1' },
                data: { status: 'ready', questionText: '新题', answerText: '答', analysis: '析', figureSvg: null, figureImage: null, figureUploadImage: null, figureSource: 'none', error: null },
            });
            expect(mocks.examQuestion.update).toHaveBeenCalledWith({ where: { id: 'q2' }, data: { status: 'failed', error: 'SOURCE_DELETED' } });
            expect(mocks.examPaper.update).toHaveBeenLastCalledWith({ where: { id: 'p1' }, data: { status: 'partial' } });
        });
    });

    describe('POST 创建 A/B 平行卷 parallel', () => {
        const parallelOptions = { subjectIds: ['s1'], scope: 'unmastered', count: 2, difficulty: 'medium', parallel: true };

        const parallelSources = [
            { id: 'e1', shortId: 'AAAAAA', questionText: '题1', questionType: 'single_choice', difficultyStars: 2, _count: { practiceRecords: 0, examQuestions: 0 } },
            { id: 'e2', shortId: 'BBBBBB', questionText: '题2', questionType: 'single_choice', difficultyStars: 3, _count: { practiceRecords: 0, examQuestions: 0 } },
            { id: 'e3', shortId: 'CCCCCC', questionText: '题3', questionType: 'fill_blank', difficultyStars: 1, _count: { practiceRecords: 0, examQuestions: 0 } },
            { id: 'e4', shortId: 'DDDDDD', questionText: '题4', questionType: 'fill_blank', difficultyStars: 4, _count: { practiceRecords: 0, examQuestions: 0 } },
        ];

        it('parallel 生成模式：两卷题目互不重复，响应包含 papers 数组', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue(parallelSources);
            mocks.examPaper.create
                .mockResolvedValueOnce({ id: 'pA', title: '数学 2026-11-04 13:00（A 卷）', requestedCount: 2, _count: { questions: 2 } })
                .mockResolvedValueOnce({ id: 'pB', title: '数学 2026-11-04 13:00（B 卷）', requestedCount: 2, _count: { questions: 2 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', parallelOptions));

            expect(response.status).toBe(201);
            const body = await response.json();
            expect(body.id).toBe('pA');
            expect(body.papers).toHaveLength(2);
            expect(body.papers[0].id).toBe('pA');
            expect(body.papers[1].id).toBe('pB');
            expect(body.warning).toBeUndefined();

            // 验证 A 卷和 B 卷的 errorItemId 不重复
            const callA = mocks.examPaper.create.mock.calls[0][0].data;
            const callB = mocks.examPaper.create.mock.calls[1][0].data;
            const idsA = callA.questions.create.map((q: { errorItemId: string }) => q.errorItemId);
            const idsB = callB.questions.create.map((q: { errorItemId: string }) => q.errorItemId);
            for (const id of idsB) {
                expect(idsA).not.toContain(id);
            }
            // 验证标题包含 A 卷和 B 卷后缀
            expect(callA.title).toContain('（A 卷）');
            expect(callB.title).toContain('（B 卷）');
        });

        it('parallel 原题直出模式：两卷题目互不重复', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany
                .mockResolvedValueOnce(parallelSources)
                .mockResolvedValueOnce([
                    { id: 'e1', shortId: 'AAAAAA', questionText: '题1', answerText: '答1', analysis: '析1', figureSvg: null, figureScale: 100, figureAlign: 'center', answerSpacePx: null, questionType: 'single_choice' },
                    { id: 'e2', shortId: 'BBBBBB', questionText: '题2', answerText: '答2', analysis: '析2', figureSvg: null, figureScale: 100, figureAlign: 'center', answerSpacePx: null, questionType: 'single_choice' },
                    { id: 'e3', shortId: 'CCCCCC', questionText: '题3', answerText: '答3', analysis: '析3', figureSvg: null, figureScale: 100, figureAlign: 'center', answerSpacePx: null, questionType: 'fill_blank' },
                    { id: 'e4', shortId: 'DDDDDD', questionText: '题4', answerText: '答4', analysis: '析4', figureSvg: null, figureScale: 100, figureAlign: 'center', answerSpacePx: null, questionType: 'fill_blank' },
                ]);
            mocks.examPaper.create
                .mockResolvedValueOnce({ id: 'pA', title: '数学（A 卷）', requestedCount: 2, _count: { questions: 2 } })
                .mockResolvedValueOnce({ id: 'pB', title: '数学（B 卷）', requestedCount: 2, _count: { questions: 2 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                ...parallelOptions, mode: 'original',
            }));

            expect(response.status).toBe(201);
            const body = await response.json();
            expect(body.papers).toHaveLength(2);
            const callA = mocks.examPaper.create.mock.calls[0][0].data;
            const callB = mocks.examPaper.create.mock.calls[1][0].data;
            const idsA = callA.questions.create.map((q: { errorItemId: string }) => q.errorItemId);
            const idsB = callB.questions.create.map((q: { errorItemId: string }) => q.errorItemId);
            for (const id of idsB) {
                expect(idsA).not.toContain(id);
            }
        });

        it('parallel 源题不足 2×count 但 B 卷至少 1 题：创建两卷并返回 warning', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            // 只有 3 题，count=2，不足 2×count=4
            mocks.errorItem.findMany.mockResolvedValue(parallelSources.slice(0, 3));
            mocks.examPaper.create
                .mockResolvedValueOnce({ id: 'pA', title: '数学（A 卷）', requestedCount: 2, _count: { questions: 2 } })
                .mockResolvedValueOnce({ id: 'pB', title: '数学（B 卷）', requestedCount: 2, _count: { questions: 1 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', parallelOptions));

            expect(response.status).toBe(201);
            const body = await response.json();
            expect(body.warning).toBe('PARALLEL_NOT_ENOUGH');
            expect(body.papers).toHaveLength(2);
            expect(body.papers[0].questionCount).toBe(2);
            expect(body.papers[1].questionCount).toBe(1);
        });

        it('parallel 连 B 卷 1 题都没有：只创建 A 卷并返回 warning', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            // 只有 2 题，count=2，B 卷 0 题
            mocks.errorItem.findMany.mockResolvedValue(parallelSources.slice(0, 2));
            mocks.examPaper.create.mockResolvedValueOnce({ id: 'pA', title: '数学（A 卷）', requestedCount: 2, _count: { questions: 2 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', parallelOptions));

            expect(response.status).toBe(201);
            const body = await response.json();
            expect(body.warning).toBe('PARALLEL_NOT_ENOUGH');
            expect(body.papers).toHaveLength(1);
            expect(mocks.examPaper.create).toHaveBeenCalledTimes(1);
        });

        it('parallel 举一反三模式 B 卷 AI 额度不足：只创建 A 卷并返回明确错误，不带题目不足 warning', async () => {
            const { consumeAiQuota } = await import('@/lib/ai-quota');
            const consumeMock = vi.mocked(consumeAiQuota);
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue(parallelSources);
            mocks.examPaper.create.mockResolvedValueOnce({ id: 'pA', title: '数学（A 卷）', requestedCount: 2, _count: { questions: 2 } });
            // A 卷额度通过，B 卷额度不足
            consumeMock
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce(NextResponse.json({ message: 'AI_DAILY_LIMIT_EXCEEDED' }, { status: 429 }));

            const response = await CREATE(json('http://localhost/api/exams', 'POST', parallelOptions));

            expect(response.status).toBe(201);
            const body = await response.json();
            expect(body.error).toBe('PARALLEL_B_QUOTA_EXCEEDED');
            // 题目充足（4 题 = 2×count），不应带题目不足 warning
            expect(body.warning).toBeUndefined();
            expect(body.papers).toHaveLength(1);
            expect(body.papers[0].id).toBe('pA');
            expect(mocks.examPaper.create).toHaveBeenCalledTimes(1);
        });

        it('parallel 举一反三模式题目不足且 B 卷额度不足：同时返回 warning 与 error', async () => {
            const { consumeAiQuota } = await import('@/lib/ai-quota');
            const consumeMock = vi.mocked(consumeAiQuota);
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            // 只有 3 题，count=2，不足 2×count=4
            mocks.errorItem.findMany.mockResolvedValue(parallelSources.slice(0, 3));
            mocks.examPaper.create.mockResolvedValueOnce({ id: 'pA', title: '数学（A 卷）', requestedCount: 2, _count: { questions: 2 } });
            consumeMock
                .mockResolvedValueOnce(null)
                .mockResolvedValueOnce(NextResponse.json({ message: 'AI_DAILY_LIMIT_EXCEEDED' }, { status: 429 }));

            const response = await CREATE(json('http://localhost/api/exams', 'POST', parallelOptions));

            expect(response.status).toBe(201);
            const body = await response.json();
            expect(body.warning).toBe('PARALLEL_NOT_ENOUGH');
            expect(body.error).toBe('PARALLEL_B_QUOTA_EXCEEDED');
            expect(body.papers).toHaveLength(1);
        });

        it('parallel=false 行为完全不变：只创建一份试卷，无 papers 数组', async () => {
            mocks.subject.findMany.mockResolvedValue([{ id: 's1', name: '数学' }]);
            mocks.errorItem.findMany.mockResolvedValue(parallelSources);
            mocks.examPaper.create.mockResolvedValue({ id: 'p1', title: '数学', requestedCount: 2, _count: { questions: 2 } });

            const response = await CREATE(json('http://localhost/api/exams', 'POST', {
                subjectIds: ['s1'], scope: 'unmastered', count: 2, difficulty: 'medium', parallel: false,
            }));

            expect(response.status).toBe(201);
            const body = await response.json();
            expect(body.id).toBe('p1');
            expect(body).not.toHaveProperty('papers');
            expect(body).not.toHaveProperty('warning');
            expect(mocks.examPaper.create).toHaveBeenCalledTimes(1);
        });
    });
});
