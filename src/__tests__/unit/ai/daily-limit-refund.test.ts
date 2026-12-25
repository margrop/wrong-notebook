import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    aiDailyLimit: 5,
    findUnique: vi.fn(),
    update: vi.fn(),
    findFirst: vi.fn(),
    deleteUsage: vi.fn(),
}));

vi.mock('@/lib/config', () => ({
    getAppConfig: () => ({ aiDailyLimit: mocks.aiDailyLimit }),
    getAppTimeZone: () => 'Asia/Shanghai',
}));

vi.mock('@/lib/db-write-queue', () => ({
    runSerializedTransaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn({
        aiDailyUsage: {
            findUnique: mocks.findUnique,
            update: mocks.update,
        },
        aiUsage: {
            findFirst: mocks.findFirst,
            delete: mocks.deleteUsage,
        },
    }),
}));

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { isRefundableUpstreamError, refundDailyAiUsage } from '@/lib/ai/daily-limit';

describe('daily-limit 上游故障额度退还', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.aiDailyLimit = 5;
    });

    it('仅对上游 5xx / 超时 / 断连错误判定为可退还', () => {
        expect(isRefundableUpstreamError(new Error('AI_SERVICE_UNAVAILABLE: 503'))).toBe(true);
        expect(isRefundableUpstreamError(new Error('AI_TIMEOUT_ERROR'))).toBe(true);
        expect(isRefundableUpstreamError(new Error('AI_CONNECTION_FAILED'))).toBe(true);
        expect(isRefundableUpstreamError(Object.assign(new Error('bad gateway'), { status: 502 }))).toBe(true);

        expect(isRefundableUpstreamError(new Error('AI_AUTH_ERROR'))).toBe(false);
        expect(isRefundableUpstreamError(new Error('AI_QUOTA_EXCEEDED'))).toBe(false);
        expect(isRefundableUpstreamError(new Error('AI_RESPONSE_ERROR'))).toBe(false);
    });

    it('退还额度时原子递减 AiDailyUsage 并删除最近一条当天 AiUsage 明细', async () => {
        mocks.findUnique.mockResolvedValue({ count: 3 });
        mocks.findFirst.mockResolvedValue({ id: 'usage-latest' });

        const ok = await refundDailyAiUsage('u1', 'analyze', new Date('2026-12-24T10:00:00Z'));

        expect(ok).toBe(true);
        expect(mocks.update).toHaveBeenCalledWith({
            where: { userId_day: { userId: 'u1', day: expect.any(String) } },
            data: { count: { decrement: 1 } },
        });
        expect(mocks.deleteUsage).toHaveBeenCalledWith({ where: { id: 'usage-latest' } });
    });

    it('当天计数为 0 或未开启每日上限时不扣成负数', async () => {
        mocks.findUnique.mockResolvedValue({ count: 0 });
        expect(await refundDailyAiUsage('u1', 'analyze')).toBe(false);
        expect(mocks.update).not.toHaveBeenCalled();

        mocks.aiDailyLimit = 0;
        expect(await refundDailyAiUsage('u1', 'analyze')).toBe(false);
    });
});
