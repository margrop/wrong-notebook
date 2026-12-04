import { LIST_POSITION_STORAGE_PREFIX, updateListPositionItem } from "@/lib/error-list/list-position";
import { SIMPLE_LIST_POSITION_PREFIX, updateSimpleListPositionItem } from "@/lib/navigation/list-return-position";

/** 连续核对队列：从列表点进某题时记录当前列表顺序与来源路径，支持在详情/校对页直接切换上一题、下一题 */
export type ReviewQueueKind = "error-item" | "import-task";

export interface ReviewQueue {
    kind: ReviewQueueKind;
    /** 来源列表页路径（仅允许站内相对路径） */
    returnHref: string;
    /** 对应的列表位置存储键，切换上下题时同步更新锚点 */
    positionKey?: string;
    /** 按列表展示顺序排列的条目 ID */
    ids: string[];
}

export interface ReviewQueuePosition {
    index: number;
    total: number;
    prevId: string | null;
    nextId: string | null;
    returnHref: string;
    positionKey?: string;
}

const REVIEW_QUEUE_PREFIX = "review-queue:";

export function reviewQueueKey(kind: ReviewQueueKind): string {
    return `${REVIEW_QUEUE_PREFIX}${kind}`;
}

function isSafeInternalPath(path: unknown): path is string {
    return typeof path === "string" && path.startsWith("/") && !path.startsWith("//");
}

export function readReviewQueue(storage: Pick<Storage, "getItem">, kind: ReviewQueueKind): ReviewQueue | null {
    try {
        const raw = storage.getItem(reviewQueueKey(kind));
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null) return null;
        const entry = parsed as Record<string, unknown>;
        if (entry.kind !== kind || !isSafeInternalPath(entry.returnHref) || !Array.isArray(entry.ids)) return null;
        const ids = entry.ids.filter((id): id is string => typeof id === "string" && id.length > 0);
        if (ids.length === 0) return null;
        const positionKey = typeof entry.positionKey === "string" && entry.positionKey.length > 0 ? entry.positionKey : undefined;
        return { kind, returnHref: entry.returnHref, ...(positionKey ? { positionKey } : {}), ids };
    } catch {
        return null;
    }
}

export function writeReviewQueue(storage: Pick<Storage, "setItem">, queue: ReviewQueue): void {
    if (!isSafeInternalPath(queue.returnHref) || queue.ids.length === 0) return;
    try {
        storage.setItem(reviewQueueKey(queue.kind), JSON.stringify(queue));
    } catch {
        // 存储不可用时静默跳过
    }
}

/** 计算当前条目在核对队列中的位置；当前条目不在队列中时返回 null，避免误用旧队列 */
export function getReviewQueuePosition(queue: ReviewQueue | null, currentId: string): ReviewQueuePosition | null {
    if (!queue || !currentId) return null;
    const index = queue.ids.indexOf(currentId);
    if (index === -1) return null;
    return {
        index,
        total: queue.ids.length,
        prevId: index > 0 ? queue.ids[index - 1] : null,
        nextId: index < queue.ids.length - 1 ? queue.ids[index + 1] : null,
        returnHref: queue.returnHref,
        positionKey: queue.positionKey,
    };
}

/** 从队列中移除已删除或已完成的条目，并返回相邻条目（优先下一题，其次上一题） */
export function removeFromReviewQueue(
    storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
    kind: ReviewQueueKind,
    removedId: string,
): { nextId: string | null; returnHref: string | null } {
    const queue = readReviewQueue(storage, kind);
    if (!queue) return { nextId: null, returnHref: null };
    const index = queue.ids.indexOf(removedId);
    if (index === -1) return { nextId: null, returnHref: null };
    const nextIds = queue.ids.filter((id) => id !== removedId);
    const nextId = nextIds[index] ?? nextIds[index - 1] ?? null;
    try {
        if (nextIds.length === 0) {
            storage.removeItem(reviewQueueKey(kind));
        } else {
            writeReviewQueue(storage, { ...queue, ids: nextIds });
        }
    } catch {
        // 存储不可用时忽略
    }
    if (nextId && queue.positionKey) {
        syncQueuePositionAnchor(storage, queue.positionKey, nextId);
    }
    return { nextId, returnHref: queue.returnHref };
}

/** 按 positionKey 前缀自动同步错题列表或通用列表的锚点 ID */
export function syncQueuePositionAnchor(
    storage: Pick<Storage, "getItem" | "setItem">,
    positionKey: string | undefined,
    itemId: string,
): void {
    if (!positionKey || !itemId) return;
    if (positionKey.startsWith(LIST_POSITION_STORAGE_PREFIX)) {
        updateListPositionItem(storage, positionKey, itemId);
    } else if (positionKey.startsWith(SIMPLE_LIST_POSITION_PREFIX)) {
        updateSimpleListPositionItem(storage, positionKey, itemId);
    }
}
