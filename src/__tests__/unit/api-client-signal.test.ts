// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { apiClient, ApiError } from '@/lib/api-client';

describe('apiClient AbortSignal & timeout merging', () => {
    const originalFetch = globalThis.fetch;

    afterEach(() => {
        globalThis.fetch = originalFetch;
        vi.useRealTimers();
    });

    it('传入自定义 signal 时，内部 timeout 依然生效并抛出 408 AI_TIMEOUT_ERROR', async () => {
        globalThis.fetch = vi.fn((_url, init?: RequestInit) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
                const err = new Error('The operation was aborted');
                err.name = 'AbortError';
                reject(err);
            });
        })) as unknown as typeof fetch;

        const caller = new AbortController();
        await expect(
            apiClient.get('/api/slow', { signal: caller.signal, timeout: 30 }),
        ).rejects.toMatchObject({
            status: 408,
            data: { message: 'AI_TIMEOUT_ERROR' },
        });
    });

    it('调用方主动 abort 时不误报为 AI_TIMEOUT_ERROR', async () => {
        globalThis.fetch = vi.fn((_url, init?: RequestInit) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
                const err = new Error('User cancelled');
                err.name = 'AbortError';
                reject(err);
            });
        })) as unknown as typeof fetch;

        const caller = new AbortController();
        const promise = apiClient.get('/api/cancel-me', { signal: caller.signal, timeout: 5000 });
        caller.abort();

        try {
            await promise;
            expect.unreachable('should have rejected');
        } catch (err) {
            expect(err).not.toBeInstanceOf(ApiError);
            expect((err as Error).name).toBe('AbortError');
        }
    });
});
