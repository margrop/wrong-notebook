import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrismaUser: { findUnique: vi.fn() },
    mockPrismaPaperGroup: { findFirst: vi.fn() },
    mockPrismaErrorItem: { findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    mockPrismaNotebookShare: { findMany: vi.fn() },
    mockPrismaSubject: { findMany: vi.fn() },
}));

vi.mock('next-auth', () => ({ getServerSession: mocks.mockGetServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.mockPrismaUser,
        paperGroup: mocks.mockPrismaPaperGroup,
        errorItem: mocks.mockPrismaErrorItem,
        notebookShare: mocks.mockPrismaNotebookShare,
        subject: mocks.mockPrismaSubject,
    },
}));

import { POST } from '@/app/api/error-items/batch-update/route';

describe('POST /api/error-items/batch-update (paperLevel)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: 'u@example.com' }, expires: '2099-01-01' });
        mocks.mockPrismaUser.findUnique.mockResolvedValue({ id: 'user-1', email: 'u@example.com', isActive: true });
        mocks.mockPrismaNotebookShare.findMany.mockResolvedValue([]);
        mocks.mockPrismaSubject.findMany.mockResolvedValue([]);
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
            { id: 'item-1', gradeSemester: null, subject: null },
            { id: 'item-2', gradeSemester: null, subject: null },
        ]);
        mocks.mockPrismaErrorItem.updateMany.mockResolvedValue({ count: 2 });
    });

    it('批量设置有效的所属卷等级', async () => {
        mocks.mockPrismaPaperGroup.findFirst.mockResolvedValue({ id: 'pg-1' });

        const res = await POST(new Request('http://localhost/api/error-items/batch-update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ['item-1', 'item-2'], paperLevel: 'pg-1' }),
        }));

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ updated: 2, failed: [] });
        expect(mocks.mockPrismaPaperGroup.findFirst).toHaveBeenCalledWith({
            where: { id: 'pg-1', userId: 'user-1', isActive: true },
            select: { id: true },
        });
        expect(mocks.mockPrismaErrorItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: { paperLevel: 'pg-1' },
        }));
    });

    it('允许传 paperLevel: null 清空所属卷等级', async () => {
        const res = await POST(new Request('http://localhost/api/error-items/batch-update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ['item-1', 'item-2'], paperLevel: null }),
        }));

        expect(res.status).toBe(200);
        expect(mocks.mockPrismaPaperGroup.findFirst).not.toHaveBeenCalled();
        expect(mocks.mockPrismaErrorItem.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: { paperLevel: null },
        }));
    });

    it('传入无效或未启用的 paperLevel 时返回 400', async () => {
        mocks.mockPrismaPaperGroup.findFirst.mockResolvedValue(null);

        const res = await POST(new Request('http://localhost/api/error-items/batch-update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids: ['item-1'], paperLevel: 'invalid-pg' }),
        }));

        expect(res.status).toBe(400);
        expect(mocks.mockPrismaErrorItem.updateMany).not.toHaveBeenCalled();
    });
});
