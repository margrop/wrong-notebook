/**
 * DELETE /api/paper-groups/:id：迁移目标不能是自身，迁移与删除在同一事务内完成。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const tx = {
        errorItem: { updateMany: vi.fn() },
        paperGroup: { delete: vi.fn() },
    };
    return {
        tx,
        getServerSession: vi.fn(),
        userFindUnique: vi.fn(),
        groupFindUnique: vi.fn(),
        groupFindFirst: vi.fn(),
        groupDelete: vi.fn(),
        errorItemCount: vi.fn(),
        transaction: vi.fn(async (operation: (client: typeof tx) => Promise<unknown>) => operation(tx)),
    };
});

vi.mock('next-auth', () => ({ getServerSession: mocks.getServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/eula/server', () => ({ isEulaPending: () => false }));
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: { findUnique: mocks.userFindUnique },
        paperGroup: { findUnique: mocks.groupFindUnique, findFirst: mocks.groupFindFirst, delete: mocks.groupDelete },
        errorItem: { count: mocks.errorItemCount },
        $transaction: mocks.transaction,
    },
}));

import { DELETE } from '@/app/api/paper-groups/[id]/route';

const session = { user: { id: 'u1', email: 'user@example.com', role: 'user' }, expires: '2099-01-01' };
const user = { id: 'u1', email: 'user@example.com', name: 'User', role: 'user' };
const deleteGroup = (query = '') => DELETE(
    new Request(`http://localhost/api/paper-groups/g1${query}`, { method: 'DELETE' }),
    { params: Promise.resolve({ id: 'g1' }) },
);

beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue(session);
    mocks.userFindUnique.mockResolvedValue(user);
    mocks.groupFindUnique.mockResolvedValue({ id: 'g1', userId: 'u1', name: '期中卷', key: null });
    mocks.errorItemCount.mockResolvedValue(2);
    mocks.groupFindFirst.mockResolvedValue({ id: 'g2', userId: 'u1', isActive: true });
});

describe('DELETE /api/paper-groups/[id]', () => {
    it('迁移目标为自身时返回 400，不迁移也不删除', async () => {
        const response = await deleteGroup('?migrateTo=g1');

        expect(response.status).toBe(400);
        expect(mocks.transaction).not.toHaveBeenCalled();
        expect(mocks.tx.errorItem.updateMany).not.toHaveBeenCalled();
        expect(mocks.tx.paperGroup.delete).not.toHaveBeenCalled();
        expect(mocks.groupDelete).not.toHaveBeenCalled();
    });

    it('合法迁移在事务内更新本用户题目并删除分组', async () => {
        const response = await deleteGroup('?migrateTo=g2');

        expect(response.status).toBe(200);
        expect(mocks.transaction).toHaveBeenCalledTimes(1);
        expect(mocks.tx.errorItem.updateMany).toHaveBeenCalledWith({
            where: { paperLevel: 'g1', userId: 'u1' },
            data: { paperLevel: 'g2' },
        });
        expect(mocks.tx.paperGroup.delete).toHaveBeenCalledWith({ where: { id: 'g1' } });
        expect(mocks.groupDelete).not.toHaveBeenCalled();
    });

    it('清空模式在事务内把本用户题目置空并删除分组', async () => {
        const response = await deleteGroup('?clear=true');

        expect(response.status).toBe(200);
        expect(mocks.tx.errorItem.updateMany).toHaveBeenCalledWith({
            where: { paperLevel: 'g1', userId: 'u1' },
            data: { paperLevel: null },
        });
        expect(mocks.tx.paperGroup.delete).toHaveBeenCalledWith({ where: { id: 'g1' } });
    });

    it('有题目且未指定迁移或清空时返回 409', async () => {
        const response = await deleteGroup();

        expect(response.status).toBe(409);
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it('分组无题目时直接删除，不开启事务', async () => {
        mocks.errorItemCount.mockResolvedValue(0);

        const response = await deleteGroup();

        expect(response.status).toBe(200);
        expect(mocks.groupDelete).toHaveBeenCalledWith({ where: { id: 'g1' } });
        expect(mocks.transaction).not.toHaveBeenCalled();
    });

    it('迁移目标不存在或停用时返回 400', async () => {
        mocks.groupFindFirst.mockResolvedValue(null);

        const response = await deleteGroup('?migrateTo=g2');

        expect(response.status).toBe(400);
        expect(mocks.transaction).not.toHaveBeenCalled();
    });
});
