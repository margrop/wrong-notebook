import "server-only";

/**
 * 耗时请求的响应暂存，供请求被浏览器中断后取回。
 *
 * 部分浏览器（如 iPhone 上的 Safari）会在服务端返回前中断等待较久的请求，fetch 抛出网络错误，
 * 而服务端仍会继续执行（AI 生成、保存等）。前端为这类请求附带随机的请求编号（X-Request-Id），
 * 服务端把最终响应按编号暂存在内存中，前端断线后通过 GET /api/requests/:id 轮询取回原本的响应。
 *
 * 只保存在当前进程内存中（生产环境为单个容器），服务重启后清空；请求编号由前端随机生成，只有发起请求的页面知道。
 * 通过条数上限与总字节配额（LRU 淘汰）控制内存占用峰值。
 */
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { createLogger } from "@/lib/logger";

const logger = createLogger('recoverable-response');

export const REQUEST_ID_HEADER = 'x-request-id';

/** 请求结束后响应保留的时长 */
export const RESPONSE_TTL_MS = 15 * 60 * 1000;
/** 进行中的请求最长保留时长（超过后视为丢失） */
const RUNNING_TTL_MS = 30 * 60 * 1000;
const MAX_ENTRIES = 200;
/** 单个响应最多暂存的字符数，超出时不保存，前端按请求失败处理 */
const MAX_BODY_LENGTH = 5_000_000;
/** 全部暂存响应的总内存字节配额默认值（64MB） */
export const DEFAULT_MAX_TOTAL_BYTES = 64 * 1024 * 1024;

const REQUEST_ID_PATTERN = /^[a-f0-9]{32}$/;

export type StoredResponse =
    | { state: 'running' }
    | { state: 'done'; status: number; body: unknown };

interface Entry {
    /** 发起请求的登录账号（管理员 view-as 时为管理员本人） */
    userId: string;
    startedAt: number;
    finishedAt: number | null;
    status: number;
    body: unknown;
    sizeBytes: number;
}

const store = globalThis as typeof globalThis & { __recoverableResponses?: Map<string, Entry> };
const entries: Map<string, Entry> = store.__recoverableResponses ??= new Map();

function getMaxTotalBytes(): number {
    const raw = process.env.RECOVERABLE_RESPONSE_MAX_BYTES;
    if (raw !== undefined) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed > 0) return Math.floor(parsed);
    }
    return DEFAULT_MAX_TOTAL_BYTES;
}

function computeTotalBytes(): number {
    let sum = 0;
    for (const entry of entries.values()) sum += entry.sizeBytes;
    return sum;
}

function touchLru(id: string, entry: Entry): void {
    entries.delete(id);
    entries.set(id, entry);
}

function prune(now: number) {
    for (const [id, entry] of entries) {
        const expired = entry.finishedAt !== null
            ? now - entry.finishedAt > RESPONSE_TTL_MS
            : now - entry.startedAt > RUNNING_TTL_MS;
        if (expired) entries.delete(id);
    }
    const maxBytes = getMaxTotalBytes();
    let totalBytes = computeTotalBytes();
    // 超出条数或总字节配额上限时，按 LRU 顺序淘汰最久未访问的条目
    for (const [id, entry] of entries) {
        if (entries.size <= MAX_ENTRIES && totalBytes <= maxBytes) break;
        entries.delete(id);
        totalBytes -= entry.sizeBytes;
    }
}

/** 校验前端传来的请求编号（32 位十六进制），无效时返回 null */
export function parseRequestId(value: string | null | undefined): string | null {
    const id = value?.trim().toLowerCase();
    return id && REQUEST_ID_PATTERN.test(id) ? id : null;
}

/** 请求归属账号；未登录时返回 null，不占用恢复缓存配额 */
async function resolveRequestOwner(): Promise<string | null> {
    try {
        const session = await getServerSession(authOptions);
        return session?.user?.id ?? session?.user?.email ?? null;
    } catch {
        return null;
    }
}

async function readBody(response: Response): Promise<{ body: unknown; sizeBytes: number }> {
    const text = await response.text();
    if (text.length > MAX_BODY_LENGTH) throw new Error('RESPONSE_TOO_LARGE');
    const sizeBytes = Buffer.byteLength(text, 'utf8');
    if (sizeBytes > getMaxTotalBytes()) throw new Error('RESPONSE_EXCEEDS_TOTAL_BUDGET');
    if (!text) return { body: null, sizeBytes: 0 };
    if ((response.headers.get('content-type') ?? '').includes('application/json')) {
        return { body: JSON.parse(text), sizeBytes };
    }
    return { body: text, sizeBytes };
}

/**
 * 包装路由处理函数：请求带有请求编号时，暂存处理结果（状态码与响应内容）供断线后取回
 */
export function withRecoverableResponse<R extends Request, A extends unknown[]>(handler: (req: R, ...args: A) => Promise<Response>) {
    return async (req: R, ...args: A): Promise<Response> => {
        const id = parseRequestId(req.headers.get(REQUEST_ID_HEADER));
        if (!id) return handler(req, ...args);

        // 未认证请求不登记，避免匿名请求刷满上限并驱逐在线用户的缓存
        const owner = await resolveRequestOwner();
        if (!owner) return handler(req, ...args);

        const now = Date.now();
        prune(now);
        // 已存在的编号不被新请求覆盖，避免不同请求的响应互相串换
        if (entries.has(id)) return handler(req, ...args);

        const entry: Entry = { userId: owner, startedAt: now, finishedAt: null, status: 0, body: null, sizeBytes: 0 };
        entries.set(id, entry);
        try {
            const response = await handler(req, ...args);
            // 鉴权失败不保留，前端按原状态处理，也不占用 15 分钟的缓存名额
            if (response.status === 401 || response.status === 403 || (response.headers.get('content-type') ?? '').includes('text/event-stream')) {
                entries.delete(id);
                return response;
            }
            try {
                const { body, sizeBytes } = await readBody(response.clone());
                entry.body = body;
                entry.sizeBytes = sizeBytes;
                entry.status = response.status;
                entry.finishedAt = Date.now();
                touchLru(id, entry);
                prune(entry.finishedAt);
            } catch (error) {
                entries.delete(id);
                logger.warn({ requestId: id, error: error instanceof Error ? error.message : String(error) }, 'Response not stored for recovery');
            }
            return response;
        } catch (error) {
            entries.delete(id);
            throw error;
        }
    };
}

/** 按请求编号查询：进行中、已结束（含响应），或不存在（请求没有到达服务端、已过期或服务重启） */
export function getStoredResponse(id: string): StoredResponse | null {
    prune(Date.now());
    const entry = entries.get(id);
    if (!entry) return null;
    touchLru(id, entry);
    return entry.finishedAt === null ? { state: 'running' } : { state: 'done', status: entry.status, body: entry.body };
}

/** 按请求编号与归属账号查询；其他账号使用同一编号时返回 null（404），防止读取他人的响应 */
export function getStoredResponseForUser(id: string, userId: string): StoredResponse | null {
    prune(Date.now());
    const entry = entries.get(id);
    if (!entry || entry.userId !== userId) return null;
    touchLru(id, entry);
    return entry.finishedAt === null ? { state: 'running' } : { state: 'done', status: entry.status, body: entry.body };
}

/** 当前暂存条目数与总字节数（用于观测与测试） */
export function getRecoverableResponseStats(): { count: number; totalBytes: number } {
    prune(Date.now());
    return { count: entries.size, totalBytes: computeTotalBytes() };
}

/** 仅供测试：清空暂存 */
export function resetRecoverableResponsesForTest(): void {
    entries.clear();
}
