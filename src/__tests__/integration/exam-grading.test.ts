/**
 * /api/exams/:id/grade 试卷逐题 AI 批改与 /api/practice/record/:id 人工修正集成测试
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => {
    const tx = {
        practiceRecord: { create: vi.fn() },
        examPaper: { update: vi.fn() },
    };
    return {
        tx,
        examAnswerCrop: { updateMany: vi.fn() },
        user: { findUnique: vi.fn() },
        examPaper: { findUnique: vi.fn() },
        errorItem: { findMany: vi.fn() },
        practiceRecord: { findUnique: vi.fn(), update: vi.fn() },
        transaction: vi.fn(async (arg: (client: typeof tx) => Promise<unknown>) => arg(tx)),
        gradeExamAnswer: vi.fn(),
        consumeAiQuota: vi.fn(),
        quotaRejectionCode: vi.fn(),
        scheduleMasteryEvaluation: vi.fn(),
        session: { user: { id: 'user-1', email: 'user@example.com', role: 'user' }, expires: '2099-01-01' },
    };
});

vi.mock('@/lib/prisma', () => ({
    prisma: {
        examAnswerCrop: mocks.examAnswerCrop,
        user: mocks.user,
        examPaper: mocks.examPaper,
        errorItem: mocks.errorItem,
        practiceRecord: mocks.practiceRecord,
        $transaction: mocks.transaction,
    },
}));
vi.mock('@/lib/ai', () => ({ getAIService: vi.fn(async () => ({ gradeExamAnswer: mocks.gradeExamAnswer })) }));
vi.mock('@/lib/ai-quota', () => ({
    consumeAiQuota: mocks.consumeAiQuota,
    quotaRejectionCode: mocks.quotaRejectionCode,
}));
vi.mock('@/lib/mastery', () => ({ scheduleMasteryEvaluation: mocks.scheduleMasteryEvaluation }));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import { POST } from '@/app/api/exams/[id]/grade/route';
import { PATCH as PATCH_RECORD } from '@/app/api/practice/record/[id]/route';

const json = (url: string, method: string, body: object) => new Request(url, {
    method,
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
});
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const cropImage = 'data:image/jpeg;base64,QUJD';

const question = (id: string, score: number | null = 5) => ({
    id,
    status: 'ready',
    errorItemId: `item-${id}`,
    questionText: '题目',
    answerText: '答案',
    analysis: '解析',
    figureSvg: null,
    score,
    questionType: '解答题',
    errorItem: { subQuestions: null, questionType: '解答题', subject: { name: '数学' } },
    answerCrops: [{ id: 'crop-1', image: cropImage }],
});

describe('/api/exams/:id/grade', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com', role: 'user', isActive: true });
        mocks.examPaper.findUnique.mockResolvedValue({
            userId: 'user-1',
            mode: 'generate',
            difficulty: 'medium',
            questions: [question('q1')],
        });
        mocks.gradeExamAnswer.mockResolvedValue({ verdict: 'correct', score: 80, comment: '解题完整', subResults: [] });
        mocks.examAnswerCrop.updateMany.mockResolvedValue({ count: 1 });
        mocks.consumeAiQuota.mockResolvedValue(null);
        mocks.tx.practiceRecord.create.mockResolvedValue({ id: 'record-1' });
        // 掌握度触发前按 id 查询写权限；默认当前用户为各错题所有者
        mocks.errorItem.findMany.mockImplementation(async ({ where }: { where: { id?: { in?: string[] } } }) =>
            (where.id?.in ?? []).map((id) => ({ id, userId: 'user-1', subjectId: null })));
    });

    it('复核预览只返回切图标识、分数与评语，不写入记录或更新掌握度', async () => {
        const response = await POST(json('http://localhost/api/exams/p1/grade', 'POST', { preview: true }), params('p1'));
        expect(await response.json()).toMatchObject({
            graded: [{ questionId: 'q1', cropId: 'crop-1', attemptId: null, scorePercent: 80, score: 4, parts: [] }],
        });
        expect(mocks.tx.practiceRecord.create).not.toHaveBeenCalled();
        expect(mocks.tx.examPaper.update).not.toHaveBeenCalled();
        const saved = mocks.examAnswerCrop.updateMany.mock.calls[0][0];
        expect(saved.where).toEqual({ id: 'crop-1', questionId: 'q1' });
        expect(JSON.parse(saved.data.aiReview)).toMatchObject({ comment: expect.stringContaining('解题完整'), confirmed: false });
        mocks.examPaper.findUnique.mockResolvedValueOnce({
            userId: 'user-1', mode: 'generate', difficulty: 'medium',
            questions: [{ ...question('q1'), answerCrops: [{ id: 'crop-1', image: cropImage, aiReview: saved.data.aiReview }] }],
        });
        const retry = await POST(json('http://localhost/api/exams/p1/grade', 'POST', { preview: true }), params('p1'));
        expect((await retry.json()).graded).toHaveLength(1);
        expect(mocks.gradeExamAnswer).toHaveBeenCalledTimes(1);
        expect(mocks.consumeAiQuota).toHaveBeenCalledTimes(1);
        expect(mocks.scheduleMasteryEvaluation).not.toHaveBeenCalled();
    });

    it('单题批改：写入判定、按分值换算得分与评语，并重新评估掌握概率', async () => {
        const response = await POST(json('http://localhost/api/exams/p1/grade', 'POST', { questionIds: ['q1'] }), params('p1'));

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            graded: [{ questionId: 'q1', attemptId: 'record-1', verdict: 'correct', scorePercent: 80, score: 4 }],
            failures: [],
        });
        const data = mocks.tx.practiceRecord.create.mock.calls[0][0].data;
        expect(data).toMatchObject({
            userId: 'user-1',
            errorItemId: 'item-q1',
            examQuestionId: 'q1',
            source: 'exam',
            result: 'correct',
            isCorrect: true,
            score: 4,
            mistakeAnalysis: 'AI 判定：正确（80%）。解题完整',
        });
        expect(mocks.gradeExamAnswer).toHaveBeenCalledWith(expect.objectContaining({
            questionText: '题目',
            answerText: '答案',
            imageBase64: 'QUJD',
            mimeType: 'image/jpeg',
        }));
        expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith(['item-q1']);
    });

    it('一题 AI 失败时保留另一题已写入的记录并返回失败状态码', async () => {
        mocks.examPaper.findUnique.mockResolvedValue({
            userId: 'user-1',
            mode: 'generate',
            difficulty: 'medium',
            questions: [question('q1'), question('q2')],
        });
        mocks.gradeExamAnswer
            .mockResolvedValueOnce({ verdict: 'correct', score: 100, comment: '正确', subResults: [] })
            .mockRejectedValueOnce(new Error('AI_TIMEOUT_ERROR: request timed out'));
        mocks.tx.practiceRecord.create.mockResolvedValueOnce({ id: 'record-1' });

        const response = await POST(json('http://localhost/api/exams/p1/grade', 'POST', { questionIds: ['q1', 'q2'] }), params('p1'));

        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.graded).toHaveLength(1);
        expect(body.graded[0].questionId).toBe('q1');
        expect(body.failures).toEqual([{ questionId: 'q2', code: 'AI_TIMEOUT_ERROR', message: 'AI_TIMEOUT_ERROR: request timed out' }]);
        expect(mocks.tx.practiceRecord.create).toHaveBeenCalledTimes(1);
    });

    it('额度耗尽且一题未批成时返回 429，停止后续调用', async () => {
        mocks.examPaper.findUnique.mockResolvedValue({
            userId: 'user-1',
            mode: 'generate',
            difficulty: 'medium',
            questions: [question('q1'), question('q2')],
        });
        mocks.consumeAiQuota.mockResolvedValue(new Response(JSON.stringify({ code: 'AI_DAILY_LIMIT_EXCEEDED' }), { status: 429 }));
        mocks.quotaRejectionCode.mockResolvedValue('AI_DAILY_LIMIT_EXCEEDED');

        const response = await POST(json('http://localhost/api/exams/p1/grade', 'POST', { questionIds: ['q1', 'q2'] }), params('p1'));

        expect(response.status).toBe(429);
        expect(await response.json()).toMatchObject({ code: 'AI_DAILY_LIMIT_EXCEEDED' });
        expect(mocks.gradeExamAnswer).not.toHaveBeenCalled();
    });

    it('没有作答切图的题目返回单题失败码', async () => {
        mocks.examPaper.findUnique.mockResolvedValue({
            userId: 'user-1',
            mode: 'generate',
            difficulty: 'medium',
            questions: [{ ...question('q1'), answerCrops: [] }],
        });

        const response = await POST(json('http://localhost/api/exams/p1/grade', 'POST', { questionIds: ['q1'] }), params('p1'));

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            graded: [],
            failures: [{ questionId: 'q1', code: 'NO_ANSWER_CROP' }],
        });
    });
});

describe('PATCH /api/practice/record/:id 人工修正判定', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com', role: 'user', isActive: true });
        mocks.practiceRecord.findUnique.mockResolvedValue({ userId: 'user-1', errorItemId: 'item-1', result: 'wrong' });
        mocks.practiceRecord.update.mockResolvedValue({ id: 'record-1' });
    });

    it('更新结果、得分与评语并重新评估掌握概率', async () => {
        const response = await PATCH_RECORD(json('http://localhost/api/practice/record/record-1', 'PATCH', {
            result: 'correct',
            score: 4.5,
            comment: ' 人工核对后改判 ',
        }), params('record-1'));

        expect(response.status).toBe(200);
        expect(mocks.practiceRecord.update).toHaveBeenCalledWith({
            where: { id: 'record-1' },
            data: { result: 'correct', isCorrect: true, score: 4.5, mistakeAnalysis: '人工核对后改判' },
        });
        expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith(['item-1']);
    });

    it('空负载或非法得分返回 400', async () => {
        const empty = await PATCH_RECORD(json('http://localhost/api/practice/record/record-1', 'PATCH', {}), params('record-1'));
        expect(empty.status).toBe(400);

        const badScore = await PATCH_RECORD(json('http://localhost/api/practice/record/record-1', 'PATCH', { score: 1.55 }), params('record-1'));
        expect(badScore.status).toBe(400);
    });
});
