/**
 * PATCH / DELETE /api/practice/record/[id] 同步刷新 ErrorItem 复习索引测试
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    user: { findUnique: vi.fn() },
    practiceRecord: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    getWritableErrorItemIds: vi.fn(),
    scheduleMasteryEvaluation: vi.fn(),
    syncErrorItemReviewSchedule: vi.fn(),
    session: { user: { email: 'user@example.com' }, expires: '2099-01-01' },
}));

vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.user,
        practiceRecord: mocks.practiceRecord,
    },
}));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/notebook-access', () => ({
    getWritableErrorItemIds: mocks.getWritableErrorItemIds,
}));
vi.mock('@/lib/mastery', () => ({
    scheduleMasteryEvaluation: mocks.scheduleMasteryEvaluation,
}));
vi.mock('@/lib/review-due', () => ({
    syncErrorItemReviewSchedule: mocks.syncErrorItemReviewSchedule,
}));

import { PATCH, DELETE } from '@/app/api/practice/record/[id]/route';

const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe('PATCH / DELETE /api/practice/record/[id] review schedule sync', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com', role: 'user', isActive: true });
        mocks.practiceRecord.findUnique.mockResolvedValue({ userId: 'user-1', errorItemId: 'item-1', result: 'wrong' });
        mocks.practiceRecord.update.mockResolvedValue({ id: 'rec-1' });
        mocks.practiceRecord.delete.mockResolvedValue({ id: 'rec-1' });
        mocks.syncErrorItemReviewSchedule.mockResolvedValue(undefined);
    });

    it('PATCH 修改练习记录后对可写错题同步刷新复习索引', async () => {
        mocks.getWritableErrorItemIds.mockResolvedValue(['item-1']);
        const req = new Request('http://localhost/api/practice/record/rec-1', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ result: 'correct' }),
        });

        const res = await PATCH(req, params('rec-1'));
        expect(res.status).toBe(200);
        expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith(['item-1']);
        expect(mocks.syncErrorItemReviewSchedule).toHaveBeenCalledWith('item-1');
    });

    it('PATCH 对只读错题不刷新复习索引', async () => {
        mocks.getWritableErrorItemIds.mockResolvedValue([]);
        const req = new Request('http://localhost/api/practice/record/rec-1', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ result: 'correct' }),
        });

        const res = await PATCH(req, params('rec-1'));
        expect(res.status).toBe(200);
        expect(mocks.scheduleMasteryEvaluation).not.toHaveBeenCalled();
        expect(mocks.syncErrorItemReviewSchedule).not.toHaveBeenCalled();
    });

    it('DELETE 删除练习记录后对可写错题同步刷新复习索引', async () => {
        mocks.getWritableErrorItemIds.mockResolvedValue(['item-1']);
        const req = new Request('http://localhost/api/practice/record/rec-1', { method: 'DELETE' });

        const res = await DELETE(req, params('rec-1'));
        expect(res.status).toBe(200);
        expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith(['item-1']);
        expect(mocks.syncErrorItemReviewSchedule).toHaveBeenCalledWith('item-1');
    });

    it('DELETE 对只读错题不刷新复习索引', async () => {
        mocks.getWritableErrorItemIds.mockResolvedValue([]);
        const req = new Request('http://localhost/api/practice/record/rec-1', { method: 'DELETE' });

        const res = await DELETE(req, params('rec-1'));
        expect(res.status).toBe(200);
        expect(mocks.scheduleMasteryEvaluation).not.toHaveBeenCalled();
        expect(mocks.syncErrorItemReviewSchedule).not.toHaveBeenCalled();
    });
});
