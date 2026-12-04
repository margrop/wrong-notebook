import { sanitizeErrorListFilters } from "@/lib/error-list/saved-filter-views";
import type { ErrorListFilters } from "@/lib/error-list/error-list-filters";

/** 返回列表时恢复位置：按错题本分开记录页码、筛选和滚动位置，放在 sessionStorage 里只影响当前会话 */
export const LIST_POSITION_STORAGE_PREFIX = "error-list-position:";
/** 未指定错题本（全库列表）时的位置键 */
export const LIST_POSITION_ALL_SCOPE = "all";

export interface ListPosition {
    page: number;
    scrollY: number;
    filters: ErrorListFilters;
    /** 离开前点击的题目 ID，返回时优先按锚点精准定位 */
    itemId?: string;
}

/** 位置键：每个错题本一份，避免在不同错题本间串页码 */
export function listPositionKey(scope: string): string {
    return `${LIST_POSITION_STORAGE_PREFIX}${scope}`;
}

/** 读取上次位置；页码、滚动距离或筛选条件不合法时返回 null */
export function readListPosition(storage: Pick<Storage, "getItem">, key: string): ListPosition | null {
    try {
        const raw = storage.getItem(key);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null) return null;
        const entry = parsed as Record<string, unknown>;
        if (typeof entry.page !== "number" || !Number.isInteger(entry.page) || entry.page < 1) return null;
        if (typeof entry.scrollY !== "number" || !Number.isFinite(entry.scrollY) || entry.scrollY < 0) return null;
        const filters = sanitizeErrorListFilters(entry.filters);
        if (!filters) return null;
        const itemId = typeof entry.itemId === "string" && entry.itemId.length > 0 ? entry.itemId : undefined;
        return itemId ? { page: entry.page, scrollY: entry.scrollY, filters, itemId } : { page: entry.page, scrollY: entry.scrollY, filters };
    } catch {
        return null;
    }
}

/** 写入上次位置；存储不可用（无痕模式）时静默失败 */
export function writeListPosition(storage: Pick<Storage, "setItem">, key: string, position: ListPosition): void {
    try {
        storage.setItem(key, JSON.stringify({
            page: position.page,
            scrollY: Math.round(position.scrollY),
            filters: position.filters,
            ...(position.itemId ? { itemId: position.itemId } : {}),
        }));
    } catch {
        // 存储满或禁用时只影响本机记忆
    }
}

/** 在详情页连续切换上下题时，同步更新列表锚点 ID，返回列表后自动定位到最后查看的那一题 */
export function updateListPositionItem(storage: Pick<Storage, "getItem" | "setItem">, key: string, itemId: string): void {
    const existing = readListPosition(storage, key);
    if (!existing || !itemId) return;
    writeListPosition(storage, key, { ...existing, itemId });
}
