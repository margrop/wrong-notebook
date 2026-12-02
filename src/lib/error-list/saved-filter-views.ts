import { buildErrorListParams } from "@/lib/error-list/error-list-filters";
import type { ErrorListFilters, QuestionTypeFilterValue, TimeFilter } from "@/lib/error-list/error-list-filters";

/** 常用筛选视图存在浏览器本地，按错题本共享同一份；只保存筛选条件，不保存分页。 */
export const SAVED_FILTER_VIEWS_STORAGE_KEY = "error-list-saved-views";
/** 视图数量上限，避免下拉菜单过长和本地存储无限增长 */
export const MAX_SAVED_FILTER_VIEWS = 8;

export interface SavedFilterView {
    id: string;
    name: string;
    filters: ErrorListFilters;
    createdAt: number;
}

const TIME_FILTERS: TimeFilter[] = ["all", "week", "month"];
const MASTERY_FILTERS = ["all", "new", "reviewing", "mastered"] as const;

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

/** 校验从本地存储读出的筛选条件；缺字段或类型不符时返回 null，不把脏数据带进列表请求 */
export function sanitizeErrorListFilters(value: unknown): ErrorListFilters | null {
    if (typeof value !== "object" || value === null) return null;
    const raw = value as Record<string, unknown>;
    const mastery = raw.mastery;
    const timeRange = raw.timeRange;
    if (typeof raw.search !== "string") return null;
    if (typeof mastery !== "string" || !MASTERY_FILTERS.includes(mastery as (typeof MASTERY_FILTERS)[number])) return null;
    if (typeof timeRange !== "string" || !TIME_FILTERS.includes(timeRange as TimeFilter)) return null;
    if (typeof raw.gradeSemester !== "string" || typeof raw.chapter !== "string") return null;
    if (typeof raw.paperLevel !== "string") return null;
    if (raw.tag !== null && typeof raw.tag !== "string") return null;
    if (!isStringArray(raw.questionTypes)) return null;
    const filters: ErrorListFilters = {
        search: raw.search,
        mastery: mastery as ErrorListFilters["mastery"],
        timeRange: timeRange as TimeFilter,
        tag: raw.tag as string | null,
        gradeSemester: raw.gradeSemester,
        chapter: raw.chapter,
        paperLevel: raw.paperLevel,
        questionTypes: raw.questionTypes as QuestionTypeFilterValue[],
    };
    if (typeof raw.subjectId === "string" && raw.subjectId) filters.subjectId = raw.subjectId;
    return filters;
}

/** 解析存储中的视图列表，非法条目跳过；不是数组或为空时返回空列表 */
export function parseSavedFilterViews(raw: string | null): SavedFilterView[] {
    if (!raw) return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];
    const views: SavedFilterView[] = [];
    for (const entry of parsed) {
        if (typeof entry !== "object" || entry === null) continue;
        const rawEntry = entry as Record<string, unknown>;
        if (typeof rawEntry.id !== "string" || typeof rawEntry.name !== "string") continue;
        if (typeof rawEntry.createdAt !== "number" || !Number.isFinite(rawEntry.createdAt)) continue;
        const filters = sanitizeErrorListFilters(rawEntry.filters);
        if (!filters) continue;
        views.push({ id: rawEntry.id, name: rawEntry.name.trim(), filters, createdAt: rawEntry.createdAt });
    }
    return views.slice(0, MAX_SAVED_FILTER_VIEWS);
}

/** 读取浏览器本地存储中的视图；存储不可用或内容损坏时返回空列表 */
export function readSavedFilterViews(storage: Pick<Storage, "getItem">): SavedFilterView[] {
    try {
        return parseSavedFilterViews(storage.getItem(SAVED_FILTER_VIEWS_STORAGE_KEY));
    } catch {
        return [];
    }
}

/** 写入视图列表，超出上限时保留最新的；写入失败只影响本机记忆 */
export function writeSavedFilterViews(storage: Pick<Storage, "setItem">, views: SavedFilterView[]): void {
    try {
        storage.setItem(SAVED_FILTER_VIEWS_STORAGE_KEY, JSON.stringify(views.slice(0, MAX_SAVED_FILTER_VIEWS)));
    } catch {
        // 无痕模式或存储已满时静默失败
    }
}

/** 以筛选条件生成视图；同一份筛选重复保存时保留原 id，便于替换 */
export function createSavedFilterView(name: string, filters: ErrorListFilters, views: SavedFilterView[], now = Date.now()): SavedFilterView {
    const signature = filtersSignature(filters);
    const existing = views.find((view) => filtersSignature(view.filters) === signature);
    return {
        id: existing?.id ?? `view-${now}-${Math.random().toString(36).slice(2, 8)}`,
        name: name.trim(),
        filters: { ...filters, questionTypes: [...filters.questionTypes] },
        createdAt: now,
    };
}

/** 合并视图：同名或同筛选的旧视图替换，超出上限时丢弃最旧的 */
export function mergeSavedFilterView(views: SavedFilterView[], view: SavedFilterView): SavedFilterView[] {
    const signature = filtersSignature(view.filters);
    const kept = views.filter((entry) => entry.name !== view.name && filtersSignature(entry.filters) !== signature);
    return [view, ...kept].slice(0, MAX_SAVED_FILTER_VIEWS);
}

/** 删除指定视图 */
export function removeSavedFilterView(views: SavedFilterView[], id: string): SavedFilterView[] {
    return views.filter((view) => view.id !== id);
}

/** 筛选条件的稳定签名；不含错题本归属，同一组筛选可在不同错题本间复用 */
export function filtersSignature(filters: ErrorListFilters): string {
    return buildErrorListParams({ ...filters, subjectId: undefined }).toString();
}

/** 判断当前筛选是否与某视图一致 */
export function matchesSavedFilterView(view: SavedFilterView, filters: ErrorListFilters): boolean {
    return filtersSignature(view.filters) === filtersSignature(filters);
}

/** 统计已启用的筛选条件数量，用于界面提示；分页和错题本归属不算筛选 */
export function countActiveFilters(filters: ErrorListFilters): number {
    let count = 0;
    if (filters.search.trim()) count += 1;
    if (filters.mastery !== "all") count += 1;
    if (filters.timeRange !== "all") count += 1;
    if (filters.tag) count += 1;
    if (filters.gradeSemester) count += 1;
    if (filters.chapter) count += 1;
    if (filters.paperLevel !== "all") count += 1;
    if (filters.questionTypes.length > 0) count += 1;
    return count;
}


