/**
 * /api/stats/weak-tags API 集成测试
 * 测试薄弱知识点排行接口：范围、学科筛选、数据隔离、查询字段
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    mockPrismaErrorItem: {
        findMany: vi.fn(),
    },
    mockPrismaSubject: {
        findFirst: vi.fn(),
    },
    mockPrismaUser: {
        findUnique: vi.fn(),
    },
    mockGetServerSession: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
    prisma: {
        errorItem: mocks.mockPrismaErrorItem,
        subject: mocks.mockPrismaSubject,
        user: mocks.mockPrismaUser,
    },
}));

vi.mock('next-auth', () => ({
    getServerSession: mocks.mockGetServerSession,
}));

vi.mock('@/lib/auth', () => ({
    authOptions: {},
}));

vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai' }));

import { GET } from '@/app/api/stats/weak-tags/route';

function makeRequest(url: string): Request {
    return new Request(url);
}

/** 薄弱知识点查询的可读错题条件：自有或已接受共享错题本 */
const ACCESS_WHERE = {
    OR: [
        { userId: 'user-123', subjectId: null },
        { subject: { userId: 'user-123' } },
        { subject: { shares: { some: { memberId: 'user-123', status: 'active' } } } },
    ],
};

describe('/api/stats/weak-tags', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetServerSession.mockResolvedValue({
            user: { id: 'user-123', email: 'user@example.com' },
            expires: '2099-01-01',
        });
        mocks.mockPrismaUser.findUnique.mockResolvedValue({ id: 'user-123', email: 'user@example.com', masteryThreshold: 50 });
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);
        mocks.mockPrismaSubject.findFirst.mockResolvedValue(null);
    });

    it('未登录时返回 401', async () => {
        mocks.mockGetServerSession.mockResolvedValue(null);

        const response = await GET(makeRequest('http://localhost/api/stats/weak-tags'));
        const data = await response.json();

        expect(response.status).toBe(401);
        expect(data.message).toBe('Authentication required');
        expect(mocks.mockPrismaErrorItem.findMany).not.toHaveBeenCalled();
    });

    it('按用户 ID 查询并只 select 轻字段', async () => {
        const response = await GET(makeRequest('http://localhost/api/stats/weak-tags'));
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.weakTags).toEqual([]);
        expect(data.range).toBe('30d');

        expect(mocks.mockPrismaErrorItem.findMany).toHaveBeenCalledTimes(1);
        const query = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0];
        // 不读题干、图片等大字段
        const selected = Object.keys(query.select).sort();
        expect(selected).toEqual([
            '_count',
            'id',
            'masteryProbability',
            'practiceRecords',
            'subject',
            'subjectId',
            'tags',
        ]);
        // 主键游标扫描，不使用 OFFSET
        expect(query.orderBy).toEqual({ id: 'asc' });
        expect(query).not.toHaveProperty('skip');
        // result 非空且属于当前账号的记录数
        expect(query.select._count).toEqual({
            select: { practiceRecords: { where: { result: { not: null }, userId: 'user-123' } } },
        });
        // 近 30 天窗口用正向白名单：嵌套关系的否定过滤会让 Prisma 无法拆分查询（错题多时触发参数上限）
        expect(query.select.practiceRecords.where.userId).toBe('user-123');
        expect(query.select.practiceRecords.where.result).toEqual({ in: ['correct', 'wrong', 'not_attempted'] });
        expect(query.select.practiceRecords.where.createdAt).toEqual({
            gte: expect.any(Date),
            lt: expect.any(Date),
        });
        // duplicate_import 在内存里排除；不读题干、图片
        expect(query.select.practiceRecords.where.source).toBeUndefined();
        expect(query.select.practiceRecords.select).toEqual({ result: true, source: true });
    });

    it('默认 30d 范围按 createdAt 过滤，7d 用更早的起点', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-11-04T08:00:00Z'));
        try {
            await GET(makeRequest('http://localhost/api/stats/weak-tags'));
            let query = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0];
            // 30d：29 天前的零点（北京时间 2026-10-06 00:00 → UTC 2026-10-05T16:00）
            expect(query.where.createdAt).toEqual({ gte: new Date('2026-10-05T16:00:00Z') });

            vi.clearAllMocks();
            await GET(makeRequest('http://localhost/api/stats/weak-tags?range=7d'));
            query = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0];
            // 7d：6 天前的零点（北京时间 2026-10-29 → UTC 2026-10-28T16:00）
            expect(query.where.createdAt).toEqual({ gte: new Date('2026-10-28T16:00:00Z') });
        } finally {
            vi.useRealTimers();
        }
    });

    it('all 范围不过滤 createdAt', async () => {
        await GET(makeRequest('http://localhost/api/stats/weak-tags?range=all'));
        const query = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0];
        expect(query.where).toEqual(ACCESS_WHERE);
    });

    it('传入合法 subjectId 时按学科筛选，并返回学科信息', async () => {
        mocks.mockPrismaSubject.findFirst.mockResolvedValue({ id: 'sub-1', name: '数学' });
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
            {
                id: 'e1',
                subjectId: 'sub-1',
                subject: { name: '数学' },
                masteryProbability: null,
                tags: [{ name: '方程', tagSet: 'default' }],
                _count: { practiceRecords: 0 },
                practiceRecords: [],
            },
        ]);

        const response = await GET(makeRequest('http://localhost/api/stats/weak-tags?subjectId=sub-1'));
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.subjectId).toBe('sub-1');
        expect(data.subjectName).toBe('数学');

        const query = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0];
        expect(query.where).toEqual({
            ...ACCESS_WHERE,
            subjectId: 'sub-1',
            createdAt: { gte: expect.any(Date) },
        });

        expect(data.weakTags).toHaveLength(1);
        expect(data.weakTags[0]).toMatchObject({
            tag: '方程',
            tagSet: 'default',
            subjectId: 'sub-1',
            subjectName: '数学',
            total: 1,
            unmastered: 1,
        });
    });

    it('传入不属于当前用户的 subjectId 时当作未筛选', async () => {
        mocks.mockPrismaSubject.findFirst.mockResolvedValue(null);

        await GET(makeRequest('http://localhost/api/stats/weak-tags?subjectId=other-sub'));

        const query = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0];
        expect(query.where).toEqual({
            ...ACCESS_WHERE,
            createdAt: { gte: expect.any(Date) },
        });
    });

    it('查询自有与共享错题本（不串入其他账号的私有错题本）', async () => {
        await GET(makeRequest('http://localhost/api/stats/weak-tags'));

        const query = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0];
        expect(query.where).toEqual({
            ...ACCESS_WHERE,
            createdAt: { gte: expect.any(Date) },
        });
    });

    it('聚合返回排序后的前 10 条且不含已掌握组', async () => {
        const items: unknown[] = Array.from({ length: 12 }, (_, i) => ({
            id: `e${i}`,
            subjectId: 'sub-1',
            subject: { name: '数学' },
            masteryProbability: null,
            tags: [{ name: `标签${i}`, tagSet: 'default' }],
            _count: { practiceRecords: 0 },
            practiceRecords: [],
        }));
        // 全部已掌握的一组
        items.push({
            id: 'mastered',
            subjectId: 'sub-1',
            subject: { name: '数学' },
            masteryProbability: 0.9,
            tags: [{ name: '已掌握标签', tagSet: 'default' }],
            _count: { practiceRecords: 2 },
            practiceRecords: [{ result: 'correct' }],
        });
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue(items);

        const response = await GET(makeRequest('http://localhost/api/stats/weak-tags'));
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.weakTags).toHaveLength(10);
        expect(data.weakTags.every((g: { unmastered: number }) => g.unmastered > 0)).toBe(true);
        expect(data.weakTags.some((g: { tag: string }) => g.tag === '已掌握标签')).toBe(false);
    });

    it('近 30 天记录使用 correct/wrong 口径统计', async () => {
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
            {
                id: 'e1',
                subjectId: 'sub-1',
                subject: { name: '数学' },
                masteryProbability: 0.2,
                tags: [{ name: '方程', tagSet: 'default' }],
                _count: { practiceRecords: 4 },
                // 数据库已按 result 白名单与近 30 天过滤，duplicate_import 在这里排除
                practiceRecords: [
                    { result: 'correct', source: 'practice' },
                    { result: 'wrong', source: 'manual' },
                    { result: 'not_attempted', source: 'practice' },
                    { result: 'wrong', source: 'duplicate_import' },
                ],
            },
        ] as unknown[]);

        const response = await GET(makeRequest('http://localhost/api/stats/weak-tags'));
        const data = await response.json();

        expect(data.weakTags[0].recentAttempted).toBe(2);
        expect(data.weakTags[0].recentCorrect).toBe(1);
        expect(data.weakTags[0].recentErrorRate).toBeCloseTo(0.5, 5);
    });

    it('近 30 天记录排除重复导入', async () => {
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
            {
                id: 'e1',
                subjectId: 'sub-1',
                subject: { name: '数学' },
                masteryProbability: 0.2,
                tags: [{ name: '方程', tagSet: 'default' }],
                _count: { practiceRecords: 3 },
                practiceRecords: [
                    { result: 'wrong', source: 'duplicate_import' },
                    { result: 'wrong', source: 'duplicate_import' },
                    { result: 'correct', source: 'practice' },
                ],
            },
        ] as unknown[]);

        const response = await GET(makeRequest('http://localhost/api/stats/weak-tags'));
        const data = await response.json();

        expect(data.weakTags[0].recentAttempted).toBe(1);
        expect(data.weakTags[0].recentCorrect).toBe(1);
        expect(data.weakTags[0].recentErrorRate).toBe(0);
    });

    it('数据库错误时返回 500', async () => {
        mocks.mockPrismaErrorItem.findMany.mockRejectedValue(new Error('Database connection failed'));

        const response = await GET(makeRequest('http://localhost/api/stats/weak-tags'));
        const data = await response.json();

        expect(response.status).toBe(500);
        expect(data.message).toBe('Failed to fetch weak tags');
    });
});

describe('/api/stats/weak-tags 按小问口径', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetServerSession.mockResolvedValue({
            user: { id: 'user-123', email: 'user@example.com' },
            expires: '2099-01-01',
        });
        mocks.mockPrismaUser.findUnique.mockResolvedValue({ id: 'user-123', email: 'user@example.com', masteryThreshold: 50 });
        mocks.mockPrismaSubject.findFirst.mockResolvedValue(null);
    });

    it('scope=sub 读取小问与逐问作答证据，只把做错小问的知识点计入薄弱', async () => {
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
            {
                id: 'e1',
                subjectId: 'sub-1',
                subject: { name: '数学', tagSet: 'default' },
                masteryProbability: null,
                tags: [{ name: '轴对称', tagSet: 'default' }],
                subQuestions: JSON.stringify([
                    { index: 1, stem: '作轴对称图形', answer: '图略', tags: ['轴对称'] },
                    { index: 2, stem: '求 PA+PB 最小', answer: 'P 点', tags: ['将军饮马'] },
                ]),
                practiceRecords: [{
                    result: 'wrong',
                    difficulty: 'medium',
                    source: 'practice',
                    createdAt: new Date('2026-11-10T08:00:00Z'),
                    subResults: JSON.stringify([
                        { index: 1, result: 'correct' },
                        { index: 2, result: 'wrong' },
                    ]),
                }],
            },
        ]);

        const response = await GET(makeRequest('http://localhost/api/stats/weak-tags?scope=sub'));
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.scope).toBe('sub');
        expect(data.weakTags.map((entry: { tag: string }) => entry.tag)).toEqual(['将军饮马']);

        const query = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0];
        expect(query.select.subQuestions).toBe(true);
        expect(query.select.subject).toEqual({ select: { name: true, tagSet: true } });
        expect(query.select.practiceRecords.where.userId).toBe('user-123');
        expect(query.select.practiceRecords.where.createdAt).toBeUndefined();
        expect(query.select.practiceRecords.select).toEqual({
            result: true,
            difficulty: true,
            subResults: true,
            source: true,
            createdAt: true,
        });
    });
});
