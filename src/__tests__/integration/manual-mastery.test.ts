import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    getServerSession: vi.fn(),
    findUser: vi.fn(),
    findErrorItem: vi.fn(),
    updateErrorItem: vi.fn(),
    getErrorItemRole: vi.fn(),
}));

vi.mock('next-auth', () => ({ getServerSession: mocks.getServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: { findUnique: mocks.findUser },
        errorItem: {
            findUnique: mocks.findErrorItem,
            update: mocks.updateErrorItem,
        },
    },
}));
vi.mock('@/lib/notebook-access', async () => {
    const actual = await vi.importActual<typeof import('@/lib/notebook-access')>('@/lib/notebook-access');
    return {
        ...actual,
        getErrorItemRole: mocks.getErrorItemRole,
    };
});

import { PATCH } from '@/app/api/error-items/[id]/mastery/route';

function makePatch(body: unknown) {
    return new Request('http://localhost/api/error-items/e1/mastery', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
}

describe('PATCH /api/error-items/[id]/mastery', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.getServerSession.mockResolvedValue({
            user: { id: 'u1', email: 'u1@localhost', role: 'user' },
            expires: '2099-01-01',
        });
        mocks.findUser.mockResolvedValue({ id: 'u1', email: 'u1@localhost', role: 'user', masteryThreshold: 50 });
        mocks.getErrorItemRole.mockResolvedValue('owner');
    });

    it('一键标熟：无需作答记录即可标记为 mastered 并保留原题', async () => {
        mocks.findErrorItem
            .mockResolvedValueOnce({ id: 'e1' })
            .mockResolvedValueOnce({ id: 'e1', user: { masteryThreshold: 50 } });
        mocks.updateErrorItem.mockResolvedValue({
            masteryLevel: 2,
            masteryProbability: 1,
            masteryReason: null,
            masterySource: 'manual',
            masteryEvaluatedAt: new Date('2026-12-19T00:00:00Z'),
        });

        const res = await PATCH(makePatch({ mastered: true }), { params: Promise.resolve({ id: 'e1' }) });
        const data = await res.json();

        expect(res.status).toBe(200);
        expect(data).toMatchObject({
            masteryStatus: 'mastered',
            masteryLevel: 2,
            masteryProbability: 1,
            masterySource: 'manual',
        });
        expect(mocks.updateErrorItem).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 'e1' },
            data: expect.objectContaining({
                masteryLevel: 2,
                masteryProbability: 1,
                masterySource: 'manual',
                masteryReason: null,
            }),
        }));
    });

    it('取消标熟：无作答记录时恢复为待复习 new', async () => {
        mocks.findErrorItem
            .mockResolvedValueOnce({ id: 'e1' })
            .mockResolvedValueOnce({ id: 'e1', user: { masteryThreshold: 50 } })
            .mockResolvedValueOnce({
                id: 'e1',
                userId: 'u1',
                masterySource: 'manual',
                questionText: 'q',
                mistakeStatus: null,
                subjectId: null,
                subject: null,
                user: { masteryThreshold: 50, aiDataConsentAt: null },
                tags: [],
                practiceRecords: [],
            })
            .mockResolvedValueOnce({
                masteryLevel: 0,
                masteryProbability: null,
                masteryReason: null,
                masterySource: null,
                masteryEvaluatedAt: null,
                _count: { practiceRecords: 0 },
            });
        mocks.updateErrorItem.mockResolvedValue({});

        const res = await PATCH(makePatch({ mastered: false }), { params: Promise.resolve({ id: 'e1' }) });
        const data = await res.json();

        expect(res.status).toBe(200);
        expect(data).toMatchObject({
            masteryStatus: 'new',
            masteryLevel: 0,
            masteryProbability: null,
            masterySource: null,
        });
    });

    it('只读共享成员不能修改标熟状态，返回 403', async () => {
        mocks.findErrorItem.mockResolvedValueOnce({ id: 'e1' });
        mocks.getErrorItemRole.mockResolvedValueOnce('read');

        const res = await PATCH(makePatch({ mastered: true }), { params: Promise.resolve({ id: 'e1' }) });
        expect(res.status).toBe(403);
        expect(mocks.updateErrorItem).not.toHaveBeenCalled();
    });

    it('题目不存在时返回 404', async () => {
        mocks.findErrorItem.mockResolvedValueOnce(null);

        const res = await PATCH(makePatch({ mastered: true }), { params: Promise.resolve({ id: 'missing' }) });
        expect(res.status).toBe(404);
    });

    it('参数非法时返回 400', async () => {
        const res = await PATCH(makePatch({ mastered: 'yes' }), { params: Promise.resolve({ id: 'e1' }) });
        expect(res.status).toBe(400);
    });
});
