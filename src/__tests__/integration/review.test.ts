/**
 * 今日待复习 API 集成测试（物化 nextReviewAt 索引查询）
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    errorItem: { findMany: vi.fn(), update: vi.fn() },
    practiceRecord: { findMany: vi.fn() },
    notebookShare: { findMany: vi.fn() },
    session: { user: { id: 'user-1', email: 'user@example.com' }, expires: '2099-01-01' } as { user: { id: string; email: string }; expires: string } | null,
}));

vi.mock('@/lib/prisma', () => ({
    prisma: {
        errorItem: mocks.errorItem,
        practiceRecord: mocks.practiceRecord,
        notebookShare: mocks.notebookShare,
        subject: { findMany: vi.fn(async () => []) },
        $transaction: vi.fn(async (ops: unknown[]) => Promise.all(ops)),
        user: { findUnique: vi.fn(async () => ({ id: 'user-1', masteryThreshold: 50 })) },
    },
}));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai' }));

import { GET } from '@/app/api/review/due/route';

const get = (query = '') => GET(new Request(`http://localhost/api/review/due${query}`));

// 已物化到期的错题（按 nextReviewAt 升序：old 在前，new 在后）
const indexedDueRows = [
    { id: 'old', nextReviewAt: new Date('2026-09-10T16:00:00.000Z'), reviewStage: 0 },
    { id: 'new', nextReviewAt: new Date('2026-10-18T16:00:00.000Z'), reviewStage: 0 },
];

describe('GET /api/review/due', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers({ toFake: ['Date'] });
        // 北京时间 2026-10-20 12:00
        vi.setSystemTime(new Date('2026-10-20T04:00:00Z'));
        mocks.session = { user: { id: 'user-1', email: 'user@example.com' }, expires: '2099-01-01' };
        mocks.notebookShare.findMany.mockResolvedValue([]);
        mocks.errorItem.findMany.mockImplementation(async (args: { where: { id?: { in: string[] }; OR?: unknown; nextReviewAt?: unknown } }) => {
            if (args.where.OR) return []; // 全部已物化，无需补齐
            if (args.where.nextReviewAt) return indexedDueRows;
            if (args.where.id) {
                return args.where.id.in.map((id) => ({ id, masteryProbability: null, subject: null, tags: [], _count: { practiceRecords: id === 'new' ? 0 : 1 } }));
            }
            return [];
        });
        mocks.practiceRecord.findMany.mockResolvedValue([]);
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('直接走物化 nextReviewAt 索引返回到期错题，不扫描 PracticeRecord', async () => {
        const response = await get();
        expect(response.status).toBe(200);
        const data = await response.json();

        expect(data.total).toBe(2);
        expect(data.items.map((item: { id: string }) => item.id)).toEqual(['old', 'new']);
        expect(data.items[0]).toMatchObject({ reviewStage: 0, masteryStatus: 'reviewing', nextReviewAt: '2026-09-10T16:00:00.000Z' });
        expect(data.items[1]).toMatchObject({ reviewStage: 0, masteryStatus: 'new' });
        expect(mocks.practiceRecord.findMany).not.toHaveBeenCalled();
    });

    it('按错题本筛选并分页', async () => {
        const response = await get('?subjectId=math&page=2&pageSize=1');
        const data = await response.json();

        const indexCall = mocks.errorItem.findMany.mock.calls.find((call) => call[0].where?.nextReviewAt);
        expect(indexCall?.[0].where).toMatchObject({ userId: 'user-1', subjectId: 'math' });
        expect(data).toMatchObject({ total: 2, page: 2, pageSize: 1, totalPages: 2 });
        expect(data.items.map((item: { id: string }) => item.id)).toEqual(['new']);
    });

    it('countOnly 跳过详情查询，响应只含数量与分页信息', async () => {
        const response = await get('?countOnly=true');
        const data = await response.json();

        expect(data).toMatchObject({ items: [], total: 2, page: 1, totalPages: 1 });
        expect(JSON.stringify(data).length).toBeLessThan(1024);
        const detailCall = mocks.errorItem.findMany.mock.calls.find((call) => call[0].select?.questionText);
        expect(detailCall).toBeUndefined();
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
