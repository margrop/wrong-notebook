/** 在错题列表多选后，将已选题目 ID 列表暂存到 sessionStorage 供打印预览页读取 */

const STORAGE_PREFIX = "print-preview-selection:";
const MAX_STORED_ENTRIES = 10;

/** 生成唯一暂存键并写入已选题目 ID；浏览器禁用存储时返回 null */
export function savePrintSelection(ids: readonly string[]): string | null {
    const uniqueIds = Array.from(new Set(ids.filter((id) => id.trim().length > 0)));
    if (uniqueIds.length === 0) return null;
    try {
        const token = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        pruneOldSelections();
        sessionStorage.setItem(`${STORAGE_PREFIX}${token}`, JSON.stringify(uniqueIds));
        return token;
    } catch {
        return null;
    }
}

/** 读取暂存的已选题目 ID；保留数据以便用户刷新打印预览页仍可继续使用 */
export function readPrintSelection(token: string | null): string[] | null {
    if (!token) return null;
    try {
        const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${token}`);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return null;
        return parsed.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
    } catch {
        return null;
    }
}

/** 解析 URL 查询参数 ?ids=id1,id2，去重并过滤空白 */
export function parsePrintIdsParam(raw: string | null): string[] {
    if (!raw) return [];
    return Array.from(new Set(raw.split(",").map((id) => id.trim()).filter((id) => id.length > 0)));
}

/** 控制暂存条目上限，避免长时间使用累积过多 sessionStorage 键 */
function pruneOldSelections(): void {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith(STORAGE_PREFIX)) keys.push(key);
    }
    if (keys.length < MAX_STORED_ENTRIES) return;
    for (const key of keys.slice(0, keys.length - MAX_STORED_ENTRIES + 1)) {
        sessionStorage.removeItem(key);
    }
}
