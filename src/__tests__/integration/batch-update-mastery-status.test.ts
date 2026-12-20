import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrismaUser: { findUnique: vi.fn() },
    mockPrismaErrorItem: { findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    mockPrismaNotebookShare: { findMany: vi.fn() },
    mockPrismaSubject: { findMany: vi.fn() },
}));

vi.mock('next-auth', () => ({ getServerSession: mocks.mockGetServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.mockPrismaUser,
        errorItem: mocks.mockPrismaErrorItem,
        notebookShare: mocks.mockPrismaNotebookShare,
        subject: mocks.mockPrismaSubject,
    },
}));

import { POST } from '@/app/api/error-items/batch-update/route';

describe('POST /api/error-items/batch-update (masteryStatus)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: 'parent@example.com' }, expires: '2099-01-01' });
        mocks.mockPrismaUser.findUnique.mockResolvedValue({ id: 'user-1', email: 'parent@example.com', isActive: true });
        mocks.mockPrismaNotebookShare.findMany.mockResolvedValue([]);
        mocks.mockPrismaSubject.findMany.mockResolvedValue([]);
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
            { id: 'item-1', gradeSemester: null, subject: null },
            { id: 'item-2', gradeSemester: null, subject: null },
        ]);
        mocks.mockPrismaErrorItem.updateMany.mockResolvedValue({ count: 2 });
    });

    it('批量修改为复习中（reviewing）', async () => {
        const res = await POST(new Request('http://localhost/api/error-items/batch-update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ['item-1', 'item-2'], masteryStatus: 'reviewing' }),
        }));

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ updated: 2, failed: [] });
        expect(mocks.mockPrismaErrorItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                masteryLevel: 1,
                masteryProbability: null,
                masteryReason: null,
                masterySource: 'manual',
                masteryEvaluatedAt: expect.any(Date),
            }),
        }));
    });

    it('批量修改为已掌握（mastered）', async () => {
        const res = await POST(new Request('http://localhost/api/error-items/batch-update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ['item-1', 'item-2'], masteryStatus: 'mastered' }),
        }));

        expect(res.status).toBe(200);
        expect(mocks.mockPrismaErrorItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                masteryLevel: 2,
                masteryProbability: 1,
                masteryReason: null,
                masterySource: 'manual',
                masteryEvaluatedAt: expect.any(Date),
            }),
        }));
    });

    it('批量修改为待复习（new）', async () => {
        const res = await POST(new Request('http://localhost/api/error-items/batch-update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ['item-1', 'item-2'], masteryStatus: 'new' }),
        }));

        expect(res.status).toBe(200);
        expect(mocks.mockPrismaErrorItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                masteryLevel: 0,
                masteryProbability: null,
                masteryReason: null,
                masterySource: 'manual',
                masteryEvaluatedAt: expect.any(Date),
            }),
        }));
    });

    it('传入非法 masteryStatus 时返回 400', async () => {
        const res = await POST(new Request('http://localhost/api/error-items/batch-update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ['item-1'], masteryStatus: 'done' }),
        }));

        expect(res.status).toBe(400);
        expect(mocks.mockPrismaErrorItem.updateMany).not.toHaveBeenCalled();
    });
});
