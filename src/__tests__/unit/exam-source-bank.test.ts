/**
 * 真题库组卷选题单元测试
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    subjectFindMany: vi.fn(),
    bankFindMany: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
    prisma: {
        subject: { findMany: mocks.subjectFindMany },
        bankQuestion: { findMany: mocks.bankFindMany },
    },
}));

import { selectBankExamSourceItems } from '@/lib/exam/exam-source-bank';
import { NO_ITEM_SOURCE } from '@/lib/exam/exam-types';

const candidates = [
    {
        id: 'bq-1', externalId: 'E1001', text: '题干一', material: '材料', optionsJson: '{"A":"1","B":"2"}',
        knowledgePoints: '["轴对称","最短路径"]', difficultyStars: 3, questionType: 'calculation', grade: 8, semester: '上',
    },
    {
        id: 'bq-2', externalId: null, text: '题干二', material: null, optionsJson: null,
        knowledgePoints: '["勾股定理"]', difficultyStars: 5, questionType: 'solution', grade: 9, semester: '下',
    },
];

const selection = {
    subjectIds: ['s1'],
    tagNames: ['轴对称'],
    questionTypes: ['calculation'],
    scope: 'unmastered' as const,
    count: 5,
    difficulty: 'medium',
};

describe('selectBankExamSourceItems', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('按错题本学段与学科限定题库，并按难度、题型和知识点筛选', async () => {
        mocks.subjectFindMany.mockResolvedValue([{ stage: 'junior_high', subjectKey: 'math' }]);
        mocks.bankFindMany.mockResolvedValue(candidates);

        const items = await selectBankExamSourceItems('user-1', selection);

        expect(mocks.subjectFindMany).toHaveBeenCalledWith({
            where: { id: { in: ['s1'] }, userId: 'user-1' },
            select: { stage: true, subjectKey: true },
        });
        const where = mocks.bankFindMany.mock.calls[0][0].where;
        expect(where).toMatchObject({
            OR: [{ stage: 'junior_high', subjectKey: 'math' }],
            difficultyStars: { in: [3] },
            AND: [{ OR: [{ questionType: { in: ['calculation'] } }] }],
        });
        // 只保留知识点匹配的题目；短 ID 优先用题库内稳定题号，缺省用 ID 前缀
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({
            id: 'bq-1', shortId: 'E1001', questionType: 'calculation', difficultyStars: 3,
            questionText: '材料\n题干一\nA. 1\nB. 2',
            tags: [{ name: '轴对称' }, { name: '最短路径' }],
            practiceCount: 0, inExam: false, lastAttempt: { result: null, isCorrect: null },
        });
    });

    it('错题本不存在或知识点全不匹配时返回空数组', async () => {
        mocks.subjectFindMany.mockResolvedValue([]);
        expect(await selectBankExamSourceItems('user-1', selection)).toEqual([]);
        expect(mocks.bankFindMany).not.toHaveBeenCalled();

        mocks.subjectFindMany.mockResolvedValue([{ stage: 'primary', subjectKey: 'math' }]);
        mocks.bankFindMany.mockResolvedValue(candidates);
        const unmatched = await selectBankExamSourceItems('user-1', { ...selection, tagNames: ['三角形'], difficulty: undefined });
        expect(unmatched).toEqual([]);
    });

    it('题目范围与上次作答结果不参与题库筛选，完全随机也返回不超过题数', async () => {
        mocks.subjectFindMany.mockResolvedValue([{ stage: 'junior_high', subjectKey: 'math' }]);
        mocks.bankFindMany.mockResolvedValue(candidates);
        const items = await selectBankExamSourceItems('user-1', {
            subjectIds: ['s1'], tagNames: ['轴对称', '勾股定理'], scope: 'mastered', count: 1,
            pickRule: 'random', lastResult: 'correct', difficulty: undefined,
        });
        expect(items).toHaveLength(1);
        expect(mocks.bankFindMany.mock.calls[0][0].where).not.toHaveProperty('difficultyStars');
    });

    it('支持按题库来源 itemSources 过滤（含 __none__）并与题型条件共存', async () => {
        mocks.subjectFindMany.mockResolvedValue([{ stage: 'junior_high', subjectKey: 'math' }]);
        mocks.bankFindMany.mockResolvedValue(candidates);

        await selectBankExamSourceItems('user-1', {
            ...selection,
            itemSources: ['2024海淀一模', NO_ITEM_SOURCE],
        });

        expect(mocks.bankFindMany.mock.calls[0][0].where.AND).toEqual([
            { OR: [{ questionType: { in: ['calculation'] } }] },
            { OR: [{ source: { in: ['2024海淀一模'] } }, { source: null }, { source: '' }] },
        ]);
    });

    it('支持按年级 grades 过滤真题库，空数组或非法年级值不写入 grade 条件', async () => {
        mocks.subjectFindMany.mockResolvedValue([{ stage: 'junior_high', subjectKey: 'math' }]);
        mocks.bankFindMany.mockResolvedValue(candidates);

        await selectBankExamSourceItems('user-1', {
            ...selection,
            grades: [7, 8, 7, 99, 0],
        });
        expect(mocks.bankFindMany.mock.calls[0][0].where.grade).toEqual({ in: [7, 8] });

        mocks.bankFindMany.mockClear();
        await selectBankExamSourceItems('user-1', {
            ...selection,
            grades: [],
        });
        expect(mocks.bankFindMany.mock.calls[0][0].where).not.toHaveProperty('grade');
    });
});
