import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    limit: 1,
}));

vi.mock('@/lib/config', () => ({
    getAppConfig: () => ({ aiConcurrencyLimit: mocks.limit }),
}));

import { runWithModelConcurrency } from '@/lib/ai/concurrency';

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => { resolve = r; });
    return { promise, resolve };
}

describe('AI concurrency fair scheduling (#244)', () => {
    beforeEach(() => {
        mocks.limit = 1;
    });

    it('交互式请求优先于后台批量任务获得槽位', async () => {
        const order: string[] = [];
        const gate = deferred();

        const p0 = runWithModelConcurrency('m1', async () => {
            order.push('running');
            await gate.promise;
        }, { userId: 'u1', priority: 'background' });

        const pBg1 = runWithModelConcurrency('m1', async () => { order.push('bg-1'); }, { userId: 'u1', priority: 'background' });
        const pBg2 = runWithModelConcurrency('m1', async () => { order.push('bg-2'); }, { userId: 'u1', priority: 'background' });
        const pInteractive = runWithModelConcurrency('m1', async () => { order.push('interactive'); }, { userId: 'u2', priority: 'interactive' });

        gate.resolve();
        await Promise.all([p0, pBg1, pBg2, pInteractive]);

        expect(order).toEqual(['running', 'interactive', 'bg-1', 'bg-2']);
    });

    it('同优先级内按用户公平轮询，单用户连续排队不饿死其他用户', async () => {
        const order: string[] = [];
        const gate = deferred();

        const p0 = runWithModelConcurrency('m2', async () => {
            order.push('init');
            await gate.promise;
        }, { userId: 'uA', priority: 'interactive' });

        const a1 = runWithModelConcurrency('m2', async () => { order.push('A1'); }, { userId: 'uA', priority: 'interactive' });
        const a2 = runWithModelConcurrency('m2', async () => { order.push('A2'); }, { userId: 'uA', priority: 'interactive' });
        const a3 = runWithModelConcurrency('m2', async () => { order.push('A3'); }, { userId: 'uA', priority: 'interactive' });
        const b1 = runWithModelConcurrency('m2', async () => { order.push('B1'); }, { userId: 'uB', priority: 'interactive' });
        const b2 = runWithModelConcurrency('m2', async () => { order.push('B2'); }, { userId: 'uB', priority: 'interactive' });

        gate.resolve();
        await Promise.all([p0, a1, a2, a3, b1, b2]);

        expect(order).toEqual(['init', 'A1', 'B1', 'A2', 'B2', 'A3']);
    });
});
