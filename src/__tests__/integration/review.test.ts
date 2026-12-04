/**
 * 今日待复习 API 集成测试
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    errorItem: { findMany: vi.fn() },
    practiceRecord: { findMany: vi.fn() },
    session: { user: { id: 'user-1', email: 'user@example.com' }, expires: '2099-01-01' } as { user: { id: string; email: string }; expires: string } | null,
}));

vi.mock('@/lib/prisma', () => ({
    prisma: {
        errorItem: mocks.errorItem,
        practiceRecord: mocks.practiceRecord,
        user: { findUnique: vi.fn(async () => ({ id: 'user-1', masteryThreshold: 50 })) },
    },
}));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai' }));

import { GET } from '@/app/api/review/due/route';

const get = (query = '') => GET(new Request(`http://localhost/api/review/due${query}`));

/** 复习候选：自有或已接受共享错题本 */
const ACCESS_WHERE = {
    OR: [
        { userId: 'user-1', subjectId: null },
        { subject: { userId: 'user-1' } },
        { subject: { shares: { some: { memberId: 'user-1', status: 'active' } } } },
    ],
};

const candidates = [
    // 录入两天前、没有作答：昨天到期
    { id: 'new', createdAt: new Date('2026-10-18T02:00:00Z') },
    // 今天刚做对一次：两天后到期
    { id: 'fresh', createdAt: new Date('2026-10-01T02:00:00Z') },
    // 很早以前做错：早已到期，应排在最前
    { id: 'old', createdAt: new Date('2026-09-01T02:00:00Z') },
];

// 作答记录单独平铺查询，按错题归组后推算计划
const answeredRecords = [
    { errorItemId: 'fresh', result: 'correct', createdAt: new Date('2026-10-20T01:00:00Z') },
    { errorItemId: 'old', result: 'wrong', createdAt: new Date('2026-09-10T02:00:00Z') },
];

describe('GET /api/review/due', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers({ toFake: ['Date'] });
        // 北京时间 2026-10-20 12:00
        vi.setSystemTime(new Date('2026-10-20T04:00:00Z'));
        mocks.session = { user: { id: 'user-1', email: 'user@example.com' }, expires: '2099-01-01' };
        mocks.errorItem.findMany.mockImplementation(async (args: { where: { id?: { in: string[] } } }) => {
            if (!args.where.id) return candidates;
            return args.where.id.in.map((id) => ({ id, masteryProbability: null, subject: null, tags: [], _count: { practiceRecords: id === 'new' ? 0 : 1 } }));
        });
        mocks.practiceRecord.findMany.mockResolvedValue(answeredRecords);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('只返回到期的错题，最早到期的在前，并附带复习计划', async () => {
        const response = await get();
        expect(response.status).toBe(200);
        const data = await response.json();

        expect(data.total).toBe(2);
        expect(data.items.map((item: { id: string }) => item.id)).toEqual(['old', 'new']);
        expect(data.items[0]).toMatchObject({ reviewStage: 0, masteryStatus: 'reviewing', nextReviewAt: '2026-09-10T16:00:00.000Z' });
        expect(data.items[1]).toMatchObject({ reviewStage: 0, masteryStatus: 'new' });
        expect(mocks.errorItem.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: ACCESS_WHERE }));
        // 作答记录用平铺查询 + 正向白名单：嵌套关系的否定过滤会让 Prisma 无法拆分查询，错题多时报参数上限
        expect(mocks.practiceRecord.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { userId: 'user-1', errorItemId: { in: ['new', 'fresh', 'old'] }, result: { in: ['correct', 'wrong'] } },
        }));
    });

    it('按错题本筛选并分页', async () => {
        const response = await get('?subjectId=math&page=2&pageSize=1');
        const data = await response.json();

        expect(mocks.errorItem.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({ where: { ...ACCESS_WHERE, subjectId: 'math' } }));
        expect(data).toMatchObject({ total: 2, page: 2, pageSize: 1, totalPages: 2 });
        expect(data.items.map((item: { id: string }) => item.id)).toEqual(['new']);
    });

    it('countOnly 跳过详情查询，响应只含数量与分页信息', async () => {
        const response = await get('?countOnly=true');
        const data = await response.json();

        expect(data).toMatchObject({ items: [], total: 2, page: 1, totalPages: 1 });
        expect(JSON.stringify(data).length).toBeLessThan(1024);
        // 仅候选扫描一次；不查详情，也不查原图是否存在
        expect(mocks.errorItem.findMany).toHaveBeenCalledTimes(1);
    });

    it('详情只 select 轻字段，原图走图片接口按需加载', async () => {
        await get();

        const detailCall = mocks.errorItem.findMany.mock.calls.find(
            (call) => call[0].select?.questionText,
        );
        expect(detailCall).toBeTruthy();
        const select = detailCall![0].select;
        for (const key of ['originalImageUrl', 'svgAnimation', 'svgAnimationEn', 'analysisFigureSvg', 'figureImage', 'figureUploadImage']) {
            expect(select).not.toHaveProperty(key);
        }
        expect(select).toHaveProperty('questionText');
        expect(select).toHaveProperty('answerText');
        expect(select._count).toEqual({ select: { practiceRecords: { where: { result: { not: null } } } } });

        const imageCall = mocks.errorItem.findMany.mock.calls.find(
            (call) => call[0].select && Object.keys(call[0].select).length === 1,
        );
        expect(imageCall![0].select).toEqual({ id: true });
        expect(imageCall![0]).toMatchObject({ where: { id: { in: ['old', 'new'] }, originalImageUrl: { not: '' } } });
    });

    it('候选超过一批时使用主键游标，不再使用 OFFSET', async () => {
        const batch = Array.from({ length: 500 }, (_, i) => ({
            id: `c${String(i).padStart(4, '0')}`,
            createdAt: new Date('2026-09-01T02:00:00Z'),
        }));
        let candidateCalls = 0;
        mocks.errorItem.findMany.mockImplementation(async (args: { where: { id?: { in: string[] } }; select?: Record<string, unknown> }) => {
            if (!args.where.id) {
                candidateCalls += 1;
                return candidateCalls === 1 ? batch : [batch[batch.length - 1]];
            }
            return args.where.id.in.map((id) => ({ id, masteryProbability: null, subject: null, tags: [], _count: { practiceRecords: 0 } }));
        });
        mocks.practiceRecord.findMany.mockResolvedValue([]);

        const response = await get('?pageSize=1');
        expect(response.status).toBe(200);

        const scans = mocks.errorItem.findMany.mock.calls.filter((call) => !call[0].where.id);
        expect(scans).toHaveLength(2);
        expect(scans[0][0]).not.toHaveProperty('skip');
        expect(scans[1][0]).toMatchObject({ cursor: { id: 'c0499' }, skip: 1 });
    });

    it('未登录时返回 401', async () => {
        mocks.session = null;
        const response = await get();
        expect(response.status).toBe(401);
    });

    it('page 或 pageSize 为非数字时返回 400', async () => {
        for (const query of ['?page=abc', '?pageSize=xyz', '?page=-1', '?pageSize=0']) {
            const response = await get(query);
            expect(response.status).toBe(400);
        }
    });
});
