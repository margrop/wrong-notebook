import { describe, expect, it, vi } from 'vitest';
import { BATCH_CHUNK_SIZE, buildBatchResults, chunkIds, runBatchChunks } from '@/lib/error-list/batch-operation';

describe('chunkIds', () => {
    it('按单次上限切分并保持顺序', () => {
        const ids = Array.from({ length: 250 }, (_, index) => `id-${index}`);
        const chunks = chunkIds(ids);
        expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 50]);
        expect(chunks.flat()).toEqual(ids);
    });

    it('空列表不产生批次', () => {
        expect(chunkIds([])).toEqual([]);
    });

    it('拒绝非正数批次大小', () => {
        expect(() => chunkIds(['a'], 0)).toThrow();
    });

    it('默认批次等于接口上限', () => {
        expect(BATCH_CHUNK_SIZE).toBe(100);
    });
});

describe('buildBatchResults', () => {
    it('按请求顺序标记每条结果，不在成功集合中的 id 为失败', () => {
        expect(buildBatchResults(['a', 'b', 'c'], new Set(['a', 'c']))).toEqual([
            { id: 'a', ok: true },
            { id: 'b', ok: false },
            { id: 'c', ok: true },
        ]);
    });
});

describe('runBatchChunks', () => {
    it('逐批提交并汇总计数、失败 id 与进度', async () => {
        const progress = vi.fn();
        const send = vi.fn(async (chunk: string[]) => {
            const failed = chunk[0] === 'id-0' || chunk[0] === 'id-100' ? [chunk[chunk.length - 1]] : [];
            return { updated: chunk.length - failed.length, failed };
        });
        const ids = Array.from({ length: 230 }, (_, index) => `id-${index}`);

        const summary = await runBatchChunks(ids, send, { onProgress: progress });

        expect(send).toHaveBeenCalledTimes(3);
        expect(send.mock.calls.map(([chunk]) => chunk.length)).toEqual([100, 100, 30]);
        expect(summary).toMatchObject({ done: 230, total: 230, failed: ['id-99', 'id-199'], cancelled: false, updated: 228 });
        expect(progress).toHaveBeenCalledTimes(3);
        expect(progress).toHaveBeenLastCalledWith({ done: 230, total: 230, failed: ['id-99', 'id-199'] });
    });

    it('取消后不再提交下一批，已完成批次保留', async () => {
        const controller = new AbortController();
        const send = vi.fn(async (chunk: string[]) => {
            controller.abort();
            return { moved: chunk.length, failed: [] };
        });
        const ids = Array.from({ length: 250 }, (_, index) => `id-${index}`);

        const summary = await runBatchChunks(ids, send, { signal: controller.signal });

        expect(send).toHaveBeenCalledTimes(1);
        expect(summary).toMatchObject({ done: 100, total: 250, cancelled: true, moved: 100, failed: [] });
    });

    it('单批网络错误在未取消时抛出', async () => {
        const send = vi.fn(async (chunk: string[]) => {
            if (chunk[0] === 'id-100') throw new Error('network');
            return { deleted: chunk.length, failed: [] };
        });
        const ids = Array.from({ length: 150 }, (_, index) => `id-${index}`);

        await expect(runBatchChunks(ids, send)).rejects.toThrow('network');
    });

    it('取消后发生的请求错误按取消处理', async () => {
        const controller = new AbortController();
        const send = vi.fn(async () => {
            controller.abort();
            throw new Error('aborted');
        });

        const summary = await runBatchChunks(['a'], send, { signal: controller.signal });

        expect(summary).toMatchObject({ done: 0, total: 1, cancelled: true });
    });
});
