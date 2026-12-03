/**
 * 大规模批量操作的公共约定：客户端按固定大小分批提交，服务端每批低于 SQLite 参数上限，
 * 返回逐条结果与失败清单，便于进度、取消与失败重试。
 */

/** 单次批量接口的 id 上限，与 src/lib/schemas/error-items.ts 中的 max(100) 一致 */
export const BATCH_CHUNK_SIZE = 100;

/** 单条 id 的处理结果 */
export interface BatchItemResult {
    id: string;
    ok: boolean;
}

/** 一个分批请求的响应；字段按操作类型出现 */
export interface BatchChunkResult {
    updated?: number;
    deleted?: number;
    moved?: number;
    failed: string[];
    results?: BatchItemResult[];
}

/** 全部批次汇总 */
export interface BatchRunSummary {
    done: number;
    total: number;
    failed: string[];
    cancelled: boolean;
    updated: number;
    deleted: number;
    moved: number;
}

/** 按请求顺序生成逐条结果；不在 okIds 中的 id 视为失败 */
export function buildBatchResults(ids: string[], okIds: Set<string>): BatchItemResult[] {
    return ids.map((id) => ({ id, ok: okIds.has(id) }));
}

/** 把 id 列表切成不超过单次上限的批次，保持原顺序 */
export function chunkIds(ids: string[], size = BATCH_CHUNK_SIZE): string[][] {
    if (size < 1) throw new Error('chunk size must be positive');
    const chunks: string[][] = [];
    for (let start = 0; start < ids.length; start += size) {
        chunks.push(ids.slice(start, start + size));
    }
    return chunks;
}

export interface BatchProgress {
    done: number;
    total: number;
    failed: string[];
}

export interface RunBatchOptions {
    /** 取消信号；下一批开始前检查，取消后已完成批次保留 */
    signal?: AbortSignal;
    /** 每批完成后回调，供界面显示进度与失败清单 */
    onProgress?: (progress: BatchProgress) => void;
    chunkSize?: number;
}

/**
 * 按批执行同一请求，汇总计数、失败 id 与取消状态。
 * 单批失败（网络错误）抛出；业务失败（不属于当前用户、不存在）在 failed 中逐条返回。
 */
export async function runBatchChunks(
    ids: string[],
    send: (chunk: string[], signal?: AbortSignal) => Promise<BatchChunkResult>,
    options: RunBatchOptions = {},
): Promise<BatchRunSummary> {
    const chunks = chunkIds(ids, options.chunkSize ?? BATCH_CHUNK_SIZE);
    const failed: string[] = [];
    let done = 0;
    let updated = 0;
    let deleted = 0;
    let moved = 0;

    for (const chunk of chunks) {
        if (options.signal?.aborted) {
            return { done, total: ids.length, failed, cancelled: true, updated, deleted, moved };
        }
        try {
            const result = await send(chunk, options.signal);
            updated += result.updated ?? 0;
            deleted += result.deleted ?? 0;
            moved += result.moved ?? 0;
            failed.push(...result.failed);
        } catch (error) {
            if (options.signal?.aborted) {
                return { done, total: ids.length, failed, cancelled: true, updated, deleted, moved };
            }
            throw error;
        }
        done += chunk.length;
        options.onProgress?.({ done, total: ids.length, failed: [...failed] });
    }

    return { done, total: ids.length, failed, cancelled: false, updated, deleted, moved };
}
