/**
 * /api/stats API 集成测试
 * 测试练习统计和数据清除接口
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Use vi.hoisted to ensure mocks are initialized before module imports
const mocks = vi.hoisted(() => ({
    mockPrismaUser: {
        findUnique: vi.fn(),
    },
    mockPrismaPracticeRecord: {
        groupBy: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        deleteMany: vi.fn(),
        findFirst: vi.fn(),
    },
    mockPrismaErrorItem: {
        deleteMany: vi.fn(),
        updateMany: vi.fn(),
    },
    scheduleMasteryEvaluation: vi.fn(),
    mockPrismaSubject: {
        findFirst: vi.fn(),
    },
    mockSession: {
        user: {
            id: 'user-123',
            email: 'user@example.com',
            name: 'Test User',
        },
        expires: '2025-12-31',
    },
}));

// Mock Prisma client
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.mockPrismaUser,
        practiceRecord: mocks.mockPrismaPracticeRecord,
        errorItem: mocks.mockPrismaErrorItem,
        subject: mocks.mockPrismaSubject,
        $transaction: vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback({
            practiceRecord: mocks.mockPrismaPracticeRecord,
            errorItem: mocks.mockPrismaErrorItem,
        })),
    },
}));
vi.mock('@/lib/mastery', () => ({
    scheduleMasteryEvaluation: mocks.scheduleMasteryEvaluation,
}));

// Mock next-auth
vi.mock('next-auth', () => ({
    getServerSession: vi.fn(() => Promise.resolve(mocks.mockSession)),
}));

vi.mock('@/lib/auth', () => ({
    authOptions: {},
}));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai' }));

// Import after mocks
import { GET as GET_PRACTICE_STATS } from '@/app/api/stats/practice/route';
import { DELETE as DELETE_PRACTICE_STATS } from '@/app/api/stats/practice/clear/route';
import { DELETE as DELETE_ERROR_ITEMS } from '@/app/api/error-items/clear/route';
import { getServerSession } from 'next-auth';
import type { Session } from 'next-auth';

function makeRequest(url: string): Request {
    return new Request(url);
}

describe('/api/stats', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getServerSession).mockResolvedValue(mocks.mockSession);
        mocks.mockPrismaUser.findUnique.mockResolvedValue({
            id: 'user-123',
            email: 'user@example.com',
            name: 'Test User',
            masteryThreshold: 50,
        });
        // 清空练习历史：默认无受影响错题、无剩余记录
        mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([]);
        mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
        mocks.mockPrismaErrorItem.updateMany.mockResolvedValue({ count: 0 });
    });

    describe('GET /api/stats/practice (获取练习统计)', () => {
        it('默认返回 30 天范围的数据', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.range).toBe('30d');
            expect(data.granularity).toBe('day');
            expect(data.activityStats).toHaveLength(30);
            expect(data.activeDays).toBe(0);
        });

        it('支持 range=7d 参数', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?range=7d'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.range).toBe('7d');
            expect(data.granularity).toBe('day');
            expect(data.activityStats).toHaveLength(7);
        });

        it('支持 range=6m 参数', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?range=6m'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.range).toBe('6m');
            expect(data.granularity).toBe('month');
            expect(data.activityStats).toHaveLength(6);
        });

        it('支持 range=all 参数', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue({ createdAt: new Date('2025-06-15T00:00:00Z') });
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?range=all'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.range).toBe('all');
            expect(data.granularity).toBe('month');
            expect(data.activityStats.length).toBeGreaterThan(1);
            expect(data.activityStats[0].date).toBe('2025-06');
        });

        it('非法 range 参数回落默认 30d', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?range=invalid'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.range).toBe('30d');
            expect(data.granularity).toBe('day');
            expect(data.activityStats).toHaveLength(30);
        });

        it('给定合法 subjectId 时只统计该学科', async () => {
            mocks.mockPrismaSubject.findFirst.mockResolvedValue({ id: 'sub-1', name: '数学' });
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue({ createdAt: new Date('2026-10-01T00:00:00Z') });
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { id: 'r1', createdAt: new Date('2026-10-15T04:00:00Z'), result: 'correct', isCorrect: true, difficulty: 'easy', subject: '数学', errorItem: null },
            ]);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?subjectId=sub-1'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.overallStats.total).toBe(1);
            expect(data.subjectId).toBe('sub-1');
            expect(data.subjectName).toBe('数学');
            expect(data.subjectStats[0].name).toBe('数学');
        });

        it('给定非法 subjectId（不属于当前用户）时当作未筛选', async () => {
            mocks.mockPrismaSubject.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { id: 'r1', createdAt: new Date('2026-10-15T04:00:00Z'), result: 'correct', isCorrect: true, difficulty: 'easy', subject: '数学', errorItem: null },
                { id: 'r2', createdAt: new Date('2026-10-15T05:00:00Z'), result: 'wrong', isCorrect: false, difficulty: 'medium', subject: '英语', errorItem: null },
            ]);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?subjectId=other-sub'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.subjectId).toBeUndefined();
            expect(data.subjectStats).toHaveLength(2);
            expect(data.overallStats.total).toBe(2);
        });

        it('给定合法 subjectId 时查询条件包含关联错题学科或快照匹配', async () => {
            mocks.mockPrismaSubject.findFirst.mockResolvedValue({ id: 'sub-1', name: '数学' });
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue({ createdAt: new Date('2026-10-01T00:00:00Z') });
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?subjectId=sub-1&range=all'));

            // 验证 findMany 调用包含学科筛选条件
            const findManyCall = mocks.mockPrismaPracticeRecord.findMany.mock.calls[0][0];
            expect(findManyCall.where).toMatchObject({
                userId: 'user-123',
                OR: [
                    { errorItem: { subjectId: 'sub-1' } },
                    { errorItem: null, subject: '数学' },
                ],
            });
        });

        it('回归：带 subjectId 时单次游标扫描同时包含学科条件且不再重复 count/groupBy', async () => {
            mocks.mockPrismaSubject.findFirst.mockResolvedValue({ id: 'sub-1', name: '数学' });
            // 非 all 范围不应触发 findFirst 查询最早记录
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?subjectId=sub-1'));

            // 非 all 范围不应查最早记录
            expect(mocks.mockPrismaPracticeRecord.findFirst).not.toHaveBeenCalled();
            // 只扫描一次；count/groupBy 不再使用
            expect(mocks.mockPrismaPracticeRecord.findMany).toHaveBeenCalledTimes(1);
            expect(mocks.mockPrismaPracticeRecord.count).not.toHaveBeenCalled();
            expect(mocks.mockPrismaPracticeRecord.groupBy).not.toHaveBeenCalled();

            const scan = mocks.mockPrismaPracticeRecord.findMany.mock.calls[0][0];
            expect(scan.where).toMatchObject({
                userId: 'user-123',
                OR: [
                    { errorItem: { subjectId: 'sub-1' } },
                    { errorItem: null, subject: '数学' },
                ],
            });
            expect(scan.orderBy).toEqual({ id: 'asc' });
            expect(scan).not.toHaveProperty('skip');
        });

        it('记录超过一批时使用主键游标，不再使用 OFFSET', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            const batch = Array.from({ length: 500 }, (_, i) => ({
                id: `r${String(i).padStart(4, '0')}`,
                createdAt: new Date(),
                result: null,
                isCorrect: null,
                difficulty: 'easy',
                subject: '数学',
                errorItem: null,
            }));
            let scanCalls = 0;
            mocks.mockPrismaPracticeRecord.findMany.mockImplementation(async () => {
                scanCalls += 1;
                return scanCalls === 1 ? batch : [batch[batch.length - 1]];
            });

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.overallStats.total).toBe(501);
            expect(mocks.mockPrismaPracticeRecord.findMany).toHaveBeenCalledTimes(2);
            const scans = mocks.mockPrismaPracticeRecord.findMany.mock.calls;
            expect(scans[0][0]).not.toHaveProperty('skip');
            expect(scans[1][0]).toMatchObject({ cursor: { id: 'r0499' }, skip: 1 });
        });

        it('按北京时间归属月份，月末 UTC 时间正确计入下个月', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-09-30T16:30:00Z'));
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { id: 'r1', createdAt: new Date('2026-09-30T16:01:00Z'), result: 'correct', isCorrect: true, difficulty: 'medium', subject: '数学', errorItem: null },
            ]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);
            try {
                const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?range=6m'));
                expect(response.status).toBe(200);
                expect((await response.json()).activityStats.at(-1)).toMatchObject({ date: '2026-10', total: 1, correct: 1 });
            } finally {
                vi.useRealTimers();
            }
        });

        it('应该排除 duplicate_import 来源的记录', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { id: 'r1', createdAt: new Date(), result: 'correct', isCorrect: true, difficulty: 'medium', subject: '数学', errorItem: null },
            ]);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            expect(response.status).toBe(200);

            // 所有查询都应包含排除 duplicate_import 的条件
            // 唯一一次扫描、groupBy/count 均已合并
            expect(mocks.mockPrismaPracticeRecord.groupBy).not.toHaveBeenCalled();
            expect(mocks.mockPrismaPracticeRecord.findMany).toHaveBeenCalledTimes(1);
            for (const call of mocks.mockPrismaPracticeRecord.findMany.mock.calls) {
                expect(call[0].where.source).toEqual({ not: 'duplicate_import' });
            }
            expect(mocks.mockPrismaPracticeRecord.count).not.toHaveBeenCalled();
        });

        it('应该返回练习统计数据', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { id: 'r1', createdAt: new Date(), result: 'correct', isCorrect: true, difficulty: 'medium', subject: '数学', errorItem: null },
                { id: 'r2', createdAt: new Date(), result: 'wrong', isCorrect: false, difficulty: 'hard', subject: '英语', errorItem: null },
            ]);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.subjectStats).toBeDefined();
            expect(data.activityStats).toBeDefined();
            expect(data.difficultyStats).toBeDefined();
            expect(data.overallStats).toBeDefined();
            expect(data.activeDays).toBeDefined();
        });

        it('应该返回正确的学科分布', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { id: 'r1', createdAt: new Date(), result: 'correct', isCorrect: true, difficulty: 'easy', subject: '数学', errorItem: null },
                { id: 'r2', createdAt: new Date(), result: 'correct', isCorrect: true, difficulty: 'easy', subject: '数学', errorItem: null },
            ]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.subjectStats[0].name).toBe('数学');
            expect(data.subjectStats[0].value).toBe(2);
        });

        it('错题学科改名后，学科分布应显示新的学科名', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                // 关联的错题学科已改名为「初中数学」，快照仍是旧名「数学」
                { id: 'r1', createdAt: new Date(), result: 'correct', isCorrect: true, difficulty: 'easy', subject: '数学', errorItem: { subject: { name: '初中数学' } } },
                { id: 'r2', createdAt: new Date(), result: 'correct', isCorrect: true, difficulty: 'easy', subject: '英语', errorItem: { subject: { name: '初中英语' } } },
            ]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            const names = data.subjectStats.map((s: { name: string }) => s.name);
            expect(names).toContain('初中数学');
            expect(names).toContain('初中英语');
            expect(names).not.toContain('数学');
            expect(names).not.toContain('英语');
            const math = data.subjectStats.find((s: { name: string }) => s.name === '初中数学');
            expect(math.value).toBe(1);
        });

        it('无关联错题时，学科分布应回退到记录快照', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { id: 'r1', createdAt: new Date(), result: 'correct', isCorrect: true, difficulty: 'easy', subject: '物理', errorItem: null },
                // 关联错题没有学科时也回退到快照
                { id: 'r2', createdAt: new Date(), result: 'wrong', isCorrect: false, difficulty: 'easy', subject: '化学', errorItem: { subject: null } },
            ]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            const stats = Object.fromEntries(data.subjectStats.map((s: { name: string, value: number }) => [s.name, s.value]));
            expect(stats['物理']).toBe(1);
            expect(stats['化学']).toBe(1);
        });

        it('既无关联错题学科也无快照时，学科分布应为 Unknown', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { id: 'r1', createdAt: new Date(), result: 'correct', isCorrect: true, difficulty: 'easy', subject: null, errorItem: null },
                { id: 'r2', createdAt: new Date(), result: 'wrong', isCorrect: false, difficulty: 'easy', subject: null, errorItem: { subject: null } },
            ]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.subjectStats).toHaveLength(1);
            expect(data.subjectStats[0].name).toBe('Unknown');
            expect(data.subjectStats[0].value).toBe(2);
        });

        it('应该返回正确的正确率', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue(
                Array.from({ length: 100 }, (_, i) => ({
                    id: `r${i}`,
                    createdAt: new Date(),
                    result: i < 75 ? 'correct' : i < 80 ? 'wrong' : null,
                    isCorrect: i < 75 ? true : i < 80 ? false : null,
                    difficulty: 'easy',
                    subject: '数学',
                    errorItem: null,
                })),
            );

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.overallStats.total).toBe(100);
            expect(data.overallStats.correct).toBe(75);
            expect(data.overallStats.attempted).toBe(80);
            expect(data.overallStats.rate).toBe('93.8');
        });

        it('应该处理零记录情况', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([]);
            mocks.mockPrismaPracticeRecord.count.mockResolvedValue(0);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.overallStats.total).toBe(0);
            expect(data.overallStats.rate).toBe(0);
            expect(data.activeDays).toBe(0);
        });

        it('应该排除 not_attempted 记录，不将其计入已作答', async () => {
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            const makeRecord = (i: number, result: string | null) => ({
                id: `r${i}`,
                createdAt: new Date(),
                result,
                isCorrect: result === 'correct' ? true : result === 'wrong' ? false : null,
                difficulty: 'easy',
                subject: '数学',
                errorItem: null,
            });
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                ...Array.from({ length: 6 }, (_, i) => makeRecord(i, 'correct')),
                ...Array.from({ length: 2 }, (_, i) => makeRecord(6 + i, 'wrong')),
                ...Array.from({ length: 2 }, (_, i) => makeRecord(8 + i, 'not_attempted')),
            ]);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.overallStats.total).toBe(10);
            expect(data.overallStats.correct).toBe(6);
            expect(data.overallStats.attempted).toBe(8);
            expect(data.overallStats.rate).toBe('75.0');
        });

        it('应该将 result 为 null 且 isCorrect 非空的旧记录视为已作答', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-10-18T12:00:00Z')); // 北京时间 2026-10-18 20:00
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            const makeRecord = (i: number, result: string | null, isCorrect: boolean | null) => ({
                id: `r${i}`,
                createdAt: new Date(),
                result,
                isCorrect,
                difficulty: i % 2 === 0 ? 'easy' : 'hard',
                subject: '数学',
                errorItem: null,
            });
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                ...Array.from({ length: 4 }, (_, i) => makeRecord(i, 'correct', true)),
                makeRecord(4, null, true),
                makeRecord(5, null, false),
                makeRecord(6, null, true),
                makeRecord(7, null, false),
                // 2 条既无 result 也无 isCorrect 的旧记录，不计入已作答
                makeRecord(8, null, null),
                makeRecord(9, null, null),
            ]);

            try {
                const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?range=6m'));
                const data = await response.json();

                expect(response.status).toBe(200);
                expect(data.overallStats.total).toBe(10);
                expect(data.overallStats.correct).toBe(6);
                expect(data.overallStats.attempted).toBe(8);
                expect(data.overallStats.rate).toBe('75.0');
                // 月度趋势：result=null 且 isCorrect=true 计入 correct
                const monthData = data.activityStats.find((m: { date: string }) => m.date === '2026-10');
                expect(monthData.total).toBe(10);
                expect(monthData.correct).toBe(6);
            } finally {
                vi.useRealTimers();
            }
        });

        it('应该计算活跃天数（范围内有练习的不同日期数）', async () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-10-18T12:00:00Z')); // 北京时间 2026-10-18 20:00
            mocks.mockPrismaPracticeRecord.findFirst.mockResolvedValue(null);
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);
            // 三条记录分别在 10-16、10-17、10-17（北京时间）
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { id: 'r1', createdAt: new Date('2026-10-15T16:30:00Z'), result: 'correct', isCorrect: true, difficulty: 'easy', subject: '数学', errorItem: null },   // 北京时间 10-16 00:30
                { id: 'r2', createdAt: new Date('2026-10-16T10:00:00Z'), result: 'wrong', isCorrect: false, difficulty: 'hard', subject: '数学', errorItem: null },   // 北京时间 10-16 18:00
                { id: 'r3', createdAt: new Date('2026-10-17T03:00:00Z'), result: 'correct', isCorrect: true, difficulty: 'medium', subject: '数学', errorItem: null }, // 北京时间 10-17 11:00
            ]);
            try {
                const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice?range=7d'));
                const data = await response.json();
                expect(response.status).toBe(200);
                // 活跃天数为 3：10-16、10-17、10-18（三条记录分别落在 10-16、10-16、10-17）
                // 等等，10-16 有两条，10-17 有一条，所以活跃天数是 2
                expect(data.activeDays).toBe(2);
            } finally {
                vi.useRealTimers();
            }
        });

        it('应该拒绝未登录用户', async () => {
            vi.mocked(getServerSession).mockResolvedValue(null);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBe('Authentication required');
        });

        it('应该拒绝 session 中没有 user 的请求', async () => {
            vi.mocked(getServerSession).mockResolvedValue({
                user: undefined,
                expires: '2025-12-31',
            } as unknown as Session);

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBe('Authentication required');
        });

        it('应该处理数据库错误', async () => {
            // 非 all 范围下不会查询最早记录，让单次扫描失败触发 500
            mocks.mockPrismaPracticeRecord.findMany.mockRejectedValue(
                new Error('Database connection failed')
            );

            const response = await GET_PRACTICE_STATS(makeRequest('http://localhost/api/stats/practice'));
            const data = await response.json();

            expect(response.status).toBe(500);
            expect(data.message).toBe('Failed to fetch stats');
        });
    });

    describe('DELETE /api/stats/practice/clear (清除练习记录)', () => {
        it('应该成功清除练习记录', async () => {
            mocks.mockPrismaPracticeRecord.deleteMany.mockResolvedValue({ count: 50 });


            const response = await DELETE_PRACTICE_STATS();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.message).toBe('Practice history cleared successfully');
            expect(data.count).toBe(50);
        });

        it('清空后无剩余记录的错题重置掌握度', async () => {
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { errorItemId: 'e1' }, { errorItemId: 'e2' },
            ]);
            mocks.mockPrismaPracticeRecord.deleteMany.mockResolvedValue({ count: 5 });
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([]);

            const response = await DELETE_PRACTICE_STATS();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.count).toBe(5);
            expect(data.masteryResetCount).toBe(2);
            expect(mocks.mockPrismaErrorItem.updateMany).toHaveBeenCalledWith({
                where: { id: { in: ['e1', 'e2'] }, OR: [{ masterySource: null }, { masterySource: { not: 'manual' } }] },
                data: {
                    masteryLevel: 0,
                    masteryProbability: null,
                    masteryReason: null,
                    masterySource: null,
                    masteryEvaluatedAt: null,
                },
            });
            expect(mocks.scheduleMasteryEvaluation).not.toHaveBeenCalled();
        });

        it('仍有其他成员练习记录时只重置空错题并重新评估其余错题', async () => {
            mocks.mockPrismaPracticeRecord.findMany.mockResolvedValue([
                { errorItemId: 'e1' }, { errorItemId: 'e2' },
            ]);
            mocks.mockPrismaPracticeRecord.deleteMany.mockResolvedValue({ count: 3 });
            mocks.mockPrismaPracticeRecord.groupBy.mockResolvedValue([
                { errorItemId: 'e2', _count: { id: 2 } },
            ]);

            const response = await DELETE_PRACTICE_STATS();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.masteryResetCount).toBe(1);
            expect(mocks.mockPrismaErrorItem.updateMany).toHaveBeenCalledWith({
                where: { id: { in: ['e1'] }, OR: [{ masterySource: null }, { masterySource: { not: 'manual' } }] },
                data: expect.objectContaining({ masteryLevel: 0 }),
            });
            expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith(['e2']);
        });

        it('应该返回清除的记录数量', async () => {
            mocks.mockPrismaPracticeRecord.deleteMany.mockResolvedValue({ count: 100 });


            const response = await DELETE_PRACTICE_STATS();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.count).toBe(100);
        });

        it('应该处理没有记录的情况', async () => {
            mocks.mockPrismaPracticeRecord.deleteMany.mockResolvedValue({ count: 0 });


            const response = await DELETE_PRACTICE_STATS();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.count).toBe(0);
        });

        it('应该拒绝未登录用户', async () => {
            vi.mocked(getServerSession).mockResolvedValue(null);


            const response = await DELETE_PRACTICE_STATS();
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBe('Authentication required');
        });

        it('应该处理数据库错误', async () => {
            mocks.mockPrismaPracticeRecord.deleteMany.mockRejectedValue(
                new Error('Database error')
            );


            const response = await DELETE_PRACTICE_STATS();
            const data = await response.json();

            expect(response.status).toBe(500);
            expect(data.message).toBe('Failed to clear stats');
        });
    });

    describe('DELETE /api/error-items/clear (清除所有错题)', () => {
        it('应该成功清除所有错题', async () => {
            mocks.mockPrismaErrorItem.deleteMany.mockResolvedValue({ count: 30 });


            const response = await DELETE_ERROR_ITEMS();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.message).toBe('Error data cleared successfully');
        });

        it('应该只清除当前用户的错题', async () => {
            mocks.mockPrismaErrorItem.deleteMany.mockResolvedValue({ count: 10 });


            await DELETE_ERROR_ITEMS();

            expect(mocks.mockPrismaErrorItem.deleteMany).toHaveBeenCalledWith({
                where: {
                    OR: [
                        { userId: 'user-123', subjectId: null },
                        { subject: { userId: 'user-123' } },
                    ],
                },
            });
        });

        it('应该拒绝未登录用户', async () => {
            vi.mocked(getServerSession).mockResolvedValue(null);


            const response = await DELETE_ERROR_ITEMS();
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBe('Authentication required');
        });

        it('应该拒绝 session 中没有 user 的请求', async () => {
            vi.mocked(getServerSession).mockResolvedValue({
                user: undefined,
                expires: '2025-12-31',
            } as unknown as Session);


            const response = await DELETE_ERROR_ITEMS();
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBe('Authentication required');
        });

        it('应该处理数据库错误', async () => {
            mocks.mockPrismaErrorItem.deleteMany.mockRejectedValue(
                new Error('Database error')
            );


            const response = await DELETE_ERROR_ITEMS();
            const data = await response.json();

            expect(response.status).toBe(500);
            expect(data.message).toBe('Failed to clear error data');
        });
    });
});
