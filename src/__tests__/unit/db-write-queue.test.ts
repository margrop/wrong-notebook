import { describe, expect, it, vi, beforeEach } from 'vitest';

const transactionMock = vi.fn();

vi.mock('@/lib/prisma', () => ({
    prisma: {
        $transaction: (...args: unknown[]) => transactionMock(...args),
    },
}));

import {
    runSerializedBatchTransaction,
    runSerializedTransaction,
    serializeWrite,
} from '@/lib/db-write-queue';

describe('db-write-queue', () => {
    beforeEach(() => {
        transactionMock.mockReset();
    });

    it('supports re-entrant serializeWrite / runSerializedTransaction without deadlocking', async () => {
        transactionMock.mockImplementationOnce(async (op: (tx: unknown) => Promise<unknown>) => op({ tag: 'tx' }));

        const result = await serializeWrite(async () => {
            return runSerializedTransaction(async () => 'nested-ok', { timeout: 60000 });
        });

        expect(result).toBe('nested-ok');
        expect(transactionMock).toHaveBeenCalledWith(expect.any(Function), {
            maxWait: 10000,
            timeout: 60000,
        });
    });

    it('serializes concurrent batch transactions and retries on SQLITE_BUSY', async () => {
        const order: string[] = [];
        let attempts = 0;

        transactionMock.mockImplementation(async (queries: unknown[]) => {
            if (queries[0] === 'first') {
                attempts++;
                if (attempts === 1) {
                    throw new Error('SQLITE_BUSY: database is locked');
                }
                order.push('first-start');
                await new Promise((r) => setTimeout(r, 20));
                order.push('first-end');
                return ['r1'];
            }
            order.push('second-start');
            order.push('second-end');
            return ['r2'];
        });

        const [first, second] = await Promise.all([
            runSerializedBatchTransaction(() => ['first'] as unknown as never[]),
            runSerializedBatchTransaction(() => ['second'] as unknown as never[]),
        ]);

        expect(attempts).toBe(2);
        expect(first).toEqual(['r1']);
        expect(second).toEqual(['r2']);
        expect(order).toEqual(['first-start', 'first-end', 'second-start', 'second-end']);
    });
});
