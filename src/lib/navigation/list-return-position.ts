/** 通用列表返回位置存储：供导入批次、识别任务等列表页记忆锚点元素、滚动位置与筛选态 */
export const SIMPLE_LIST_POSITION_PREFIX = "list-return-position:";

export interface SimpleListPosition {
    scrollY: number;
    /** 离开前点击的条目 ID，返回时优先按锚点精准定位 */
    itemId?: string;
    /** 可选的列表筛选值（如识别任务页的筛选 tab） */
    filter?: string;
}

export function simpleListPositionKey(scope: string): string {
    return `${SIMPLE_LIST_POSITION_PREFIX}${scope}`;
}

export function readSimpleListPosition(storage: Pick<Storage, "getItem">, key: string): SimpleListPosition | null {
    try {
        const raw = storage.getItem(key);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null) return null;
        const entry = parsed as Record<string, unknown>;
        if (typeof entry.scrollY !== "number" || !Number.isFinite(entry.scrollY) || entry.scrollY < 0) return null;
        const itemId = typeof entry.itemId === "string" && entry.itemId.length > 0 ? entry.itemId : undefined;
        const filter = typeof entry.filter === "string" && entry.filter.length > 0 ? entry.filter : undefined;
        return {
            scrollY: entry.scrollY,
            ...(itemId ? { itemId } : {}),
            ...(filter ? { filter } : {}),
        };
    } catch {
        return null;
    }
}

export function writeSimpleListPosition(storage: Pick<Storage, "setItem">, key: string, position: SimpleListPosition): void {
    try {
        storage.setItem(key, JSON.stringify({
            scrollY: Math.round(position.scrollY),
            ...(position.itemId ? { itemId: position.itemId } : {}),
            ...(position.filter ? { filter: position.filter } : {}),
        }));
    } catch {
        // 存储不可用或配额满时静默失败
    }
}

/** 在详情页或校对页切换上下题时，同步更新来源列表的锚点 ID */
export function updateSimpleListPositionItem(storage: Pick<Storage, "getItem" | "setItem">, key: string, itemId: string): void {
    const existing = readSimpleListPosition(storage, key);
    if (!existing || !itemId) return;
    writeSimpleListPosition(storage, key, { ...existing, itemId });
}
