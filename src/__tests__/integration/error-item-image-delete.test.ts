import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    mockGetServerSession: vi.fn(),
    mockPrismaUser: { findUnique: vi.fn() },
    mockPrismaErrorItem: { findUnique: vi.fn(), update: vi.fn() },
}));

vi.mock('next-auth', () => ({ getServerSession: mocks.mockGetServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.mockPrismaUser,
        errorItem: mocks.mockPrismaErrorItem,
    },
}));

import { DELETE } from '@/app/api/error-items/[id]/image/route';

describe('DELETE /api/error-items/:id/image (#221)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockGetServerSession.mockResolvedValue({ user: { email: 'u@example.com' }, expires: '2099-01-01' });
        mocks.mockPrismaUser.findUnique.mockResolvedValue({ id: 'user-1', email: 'u@example.com', isActive: true });
    });

    it('允许有写权限的用户清空原题图片', async () => {
        mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({
            userId: 'user-1',
            subject: null,
        });
        mocks.mockPrismaErrorItem.update.mockResolvedValue({ id: 'item-1', originalImageUrl: '' });

        const res = await DELETE(
            new Request('http://localhost/api/error-items/item-1/image', { method: 'DELETE' }),
            { params: Promise.resolve({ id: 'item-1' }) },
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ originalImageUrl: '' });
        expect(mocks.mockPrismaErrorItem.update).toHaveBeenCalledWith({
            where: { id: 'item-1' },
            data: { originalImageUrl: '' },
        });
    });

    it('无权或错题不存在时返回 404', async () => {
        mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({
            userId: 'other-user',
            subject: { userId: 'other-user', shares: [] },
        });

        const res = await DELETE(
            new Request('http://localhost/api/error-items/item-1/image', { method: 'DELETE' }),
            { params: Promise.resolve({ id: 'item-1' }) },
        );

        expect(res.status).toBe(404);
        expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
    });
});
