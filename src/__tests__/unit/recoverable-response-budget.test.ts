import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    getServerSession: vi.fn(),
}));

vi.mock('next-auth', () => ({ getServerSession: mocks.getServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import {
    getRecoverableResponseStats,
    getStoredResponse,
    REQUEST_ID_HEADER,
    resetRecoverableResponsesForTest,
    withRecoverableResponse,
} from '@/lib/recoverable-response';

describe('recoverable-response total byte budget & LRU (#255)', () => {
    const originalEnv = process.env.RECOVERABLE_RESPONSE_MAX_BYTES;

    beforeEach(() => {
        vi.clearAllMocks();
        resetRecoverableResponsesForTest();
        process.env.RECOVERABLE_RESPONSE_MAX_BYTES = '250';
        mocks.getServerSession.mockResolvedValue({ user: { id: 'u1', email: 'u1@example.com' } });
    });

    afterEach(() => {
        resetRecoverableResponsesForTest();
        if (originalEnv === undefined) delete process.env.RECOVERABLE_RESPONSE_MAX_BYTES;
        else process.env.RECOVERABLE_RESPONSE_MAX_BYTES = originalEnv;
    });

    it('超出总字节配额时按 LRU 淘汰最久未访问条目，总内存严格受控', async () => {
        const makeHandler = (payload: string) =>
            withRecoverableResponse(async () => new Response(JSON.stringify({ data: payload }), {
                status: 200,
                headers: { 'content-type': 'application/json' },
            }));

        const id1 = '11111111111111111111111111111111';
        const id2 = '22222222222222222222222222222222';
        const id3 = '33333333333333333333333333333333';

        await makeHandler('a'.repeat(90))(new Request('http://localhost/t', { headers: { [REQUEST_ID_HEADER]: id1 } }));
        await makeHandler('b'.repeat(90))(new Request('http://localhost/t', { headers: { [REQUEST_ID_HEADER]: id2 } }));

        // 访问 id1 刷新其 LRU 顺序，使 id2 成为最久未访问
        expect(getStoredResponse(id1)).toMatchObject({ state: 'done', status: 200 });

        await makeHandler('c'.repeat(90))(new Request('http://localhost/t', { headers: { [REQUEST_ID_HEADER]: id3 } }));

        const stats = getRecoverableResponseStats();
        expect(stats.totalBytes).toBeLessThanOrEqual(250);
        expect(getStoredResponse(id2)).toBeNull();
        expect(getStoredResponse(id1)).not.toBeNull();
        expect(getStoredResponse(id3)).not.toBeNull();
    });
});
