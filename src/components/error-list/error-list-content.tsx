"use client";

import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Inbox } from "lucide-react";
import { ErrorItemCard } from "@/components/error-list/error-item-card";
import { ErrorListFiltersPanel } from "@/components/error-list/error-list-filters-panel";
import type { KnowledgeFilterChange } from "@/components/error-list/error-list-filters-panel";
import { ErrorListToolbar } from "@/components/error-list/error-list-toolbar";
import { MobileFilterSheet } from "@/components/error-list/mobile-filter-sheet";
import { ErrorListSelectionBar } from "@/components/error-list-selection-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { Pagination } from "@/components/ui/pagination";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import {
    DEFAULT_PAGE_SIZE,
    DEFERRED_RENDER_THRESHOLD,
    PAGE_SIZE_STORAGE_KEY,
    parsePageSizeOption,
} from "@/lib/constants/pagination";
import { buildErrorListParams } from "@/lib/error-list/error-list-filters";
import { useBatchRunner } from "@/lib/hooks/use-batch-runner";
import { scheduleReturnScroll, useReturnHighlight, useThrottledScrollSaver } from "@/lib/hooks/use-list-return-position";
import type { RestoreTarget } from "@/lib/hooks/use-list-return-position";
import { countActiveFilters, createSavedFilterView, mergeSavedFilterView, readSavedFilterViews, removeSavedFilterView, writeSavedFilterViews } from "@/lib/error-list/saved-filter-views";
import { LIST_POSITION_ALL_SCOPE, listPositionKey, readListPosition, writeListPosition } from "@/lib/error-list/list-position";
import { writeReviewQueue } from "@/lib/navigation/review-queue";
import { NO_QUESTION_TYPE } from "@/lib/question/question-type";
import { parseSeqNoQuery } from "@/lib/seq-no/seq-no-format";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { locateByShortId } from "@/lib/short-id/short-id-client";
import { isShortId } from "@/lib/short-id/short-id-format";
import type { ErrorListFilters, PaperLevelFilter as PaperLevel, TimeFilter } from "@/lib/error-list/error-list-filters";
import type { SavedFilterView } from "@/lib/error-list/saved-filter-views";
import type { BatchChunkResult, BatchRunSummary } from "@/lib/error-list/batch-operation";
import type { MasteryStatus } from "@/lib/mastery-status";
import type { ErrorItemSummary, PaginatedResponse } from "@/types/api";

interface ErrorListContentProps {
    subjectId?: string;
    subjectName?: string;
    tagSet?: string;
    /** 只读共享错题本：隐藏多选与批量操作入口 */
    readOnly?: boolean;
    /** 仅所有者或管理员可批量删除 */
    canDelete?: boolean;
    /** 首次进入时的初始筛选（由外层从 URL 解析后传入），之后改筛选不回写 */
    initialMastery?: MasteryStatus;
    initialTag?: string;
}

/** 界面筛选值（未设置题型用 NO_QUESTION_TYPE）转成列表请求值（"none"） */
function toRequestQuestionTypes(values: string[]): ErrorListFilters["questionTypes"] {
    return values.map((value) => value === NO_QUESTION_TYPE ? "none" : value) as ErrorListFilters["questionTypes"];
}

/** 列表请求值转回界面筛选值 */
function toUiQuestionTypes(values: ErrorListFilters["questionTypes"]): string[] {
    return values.map((value) => value === "none" ? NO_QUESTION_TYPE : value);
}

export function ErrorListContent({ subjectId, subjectName, tagSet = 'default', readOnly = false, canDelete = true, initialMastery, initialTag }: ErrorListContentProps) {
    const { t } = useLanguage();
    const router = useRouter();
    const pathname = usePathname() || (subjectId ? `/notebooks/${subjectId}` : "/notebooks");
    const [items, setItems] = useState<ErrorItemSummary[]>([]);
    const [loading, setLoading] = useState(true);
    /** 请求失败时展示错误与重试，避免把空列表误当成「暂无错题」 */
    const [loadError, setLoadError] = useState(false);
    const [search, setSearch] = useState("");
    const [masteryFilter, setMasteryFilter] = useState<"all" | MasteryStatus>(initialMastery ?? "all");
    const [timeFilter, setTimeFilter] = useState<TimeFilter>("all");
    const [gradeFilter, setGradeFilter] = useState("");
    const [chapterFilter, setChapterFilter] = useState("");
    const [paperLevelFilter, setPaperLevelFilter] = useState<PaperLevel>("all");
    const [questionTypesFilter, setQuestionTypesFilter] = useState<string[]>([]);
    const [selectedTag, setSelectedTag] = useState<string | null>(initialTag ?? null);
    // 分页状态
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(() => {
        if (typeof window === "undefined") return DEFAULT_PAGE_SIZE;
        try {
            return parsePageSizeOption(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY)) ?? DEFAULT_PAGE_SIZE;
        } catch {
            return DEFAULT_PAGE_SIZE;
        }
    });
    const [total, setTotal] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    // 多选模式状态
    const [isSelectMode, setIsSelectMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const deleteRunner = useBatchRunner();
    // 常用筛选视图与移动端筛选抽屉
    const [savedViews, setSavedViews] = useState<SavedFilterView[]>([]);
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
    /** 返回列表后待恢复的锚点/滚动位置；null 表示无需恢复 */
    const pendingRestoreRef = useRef<RestoreTarget | null>(null);
    /** 恢复位置引起的筛选变化不重置页码；普通筛选变化仍回到第一页 */
    const restoringPositionRef = useRef(false);
    /** 已完成本地位置读取后才允许发起请求与写回存储，避免首轮发无效第 1 页请求或把 scrollY=0 覆写进去 */
    const [positionHydrated, setPositionHydrated] = useState(false);
    /** 最近一次点击进入详情的题目 ID，用于滚动保存时保留锚点 */
    const lastItemIdRef = useRef<string | undefined>(undefined);
    /** 请求递增序号：丢弃过期响应，避免竞态下提前消费滚动恢复标记 */
    const fetchSeqRef = useRef(0);
    const { highlightedId, triggerHighlight } = useReturnHighlight();
    const hasInitialUrlFilters = Boolean(initialMastery || initialTag);

    const filters: ErrorListFilters = useMemo(() => ({
        subjectId, search, mastery: masteryFilter, timeRange: timeFilter, tag: selectedTag,
        gradeSemester: gradeFilter, chapter: chapterFilter, paperLevel: paperLevelFilter,
        questionTypes: toRequestQuestionTypes(questionTypesFilter),
    }), [subjectId, search, masteryFilter, timeFilter, selectedTag, gradeFilter, chapterFilter, paperLevelFilter, questionTypesFilter]);

    const activeFilterCount = countActiveFilters(filters);
    const scopeKey = useMemo(() => listPositionKey(subjectId ?? LIST_POSITION_ALL_SCOPE), [subjectId]);
    // 卸载时用 ref 取最新的页码与筛选，避免 cleanup 捕获旧值
    const filtersRef = useRef(filters);
    const pageRef = useRef(page);
    useEffect(() => {
        filtersRef.current = filters;
        pageRef.current = page;
    }, [filters, page]);

    /** 把筛选条件一次性应用到界面并回到第一页 */
    const applyFilters = useCallback((next: ErrorListFilters) => {
        setSearch(next.search);
        setMasteryFilter(next.mastery);
        setTimeFilter(next.timeRange);
        setSelectedTag(next.tag);
        setGradeFilter(next.gradeSemester);
        setChapterFilter(next.chapter);
        setPaperLevelFilter(next.paperLevel);
        setQuestionTypesFilter(toUiQuestionTypes(next.questionTypes));
        setPage(1);
    }, []);

    const handleFilterChange = useCallback(({ gradeSemester, chapter, tag }: KnowledgeFilterChange) => {
        if (gradeSemester !== undefined) setGradeFilter(gradeSemester);
        if (chapter !== undefined) setChapterFilter(chapter);
        // KnowledgeFilter 清除标签时传入 { tag: undefined }，统一转成 null
        setSelectedTag(tag === undefined ? null : tag);

        // 清除年级时一并清除章节和标签，清除章节时只清章节
        if (!gradeSemester) {
            setGradeFilter("");
            setChapterFilter("");
            setSelectedTag(null);
        } else if (!chapter) {
            setChapterFilter("");
        }
        setPage(1); // 筛选变化时重置页码
    }, []);

    const clearFilters = () => applyFilters({
        subjectId,
        search: "",
        mastery: "all",
        timeRange: "all",
        tag: null,
        gradeSemester: "",
        chapter: "",
        paperLevel: "all",
        questionTypes: [],
    });

    // 多选模式相关函数
    const toggleSelectMode = () => {
        setIsSelectMode(!isSelectMode);
        setSelectedIds(new Set());
    };

    const toggleSelectItem = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const fetchItems = useCallback(async () => {
        const seq = ++fetchSeqRef.current;
        setLoading(true);
        setLoadError(false);
        try {
            const params = buildErrorListParams(filters);
            params.append("page", page.toString());
            params.append("pageSize", pageSize.toString());
            const response = await apiClient.get<PaginatedResponse<ErrorItemSummary>>(`/api/error-items/list?${params.toString()}`);
            if (seq !== fetchSeqRef.current) return;
            setItems(response.items);
            setTotal(response.total);
            setTotalPages(response.totalPages);
        } catch (error) {
            if (seq !== fetchSeqRef.current) return;
            setLoadError(true);
            frontendLogger.error('[ErrorList]', 'Failed to fetch error items', { error });
        } finally {
            if (seq === fetchSeqRef.current) {
                setLoading(false);
            }
        }
    }, [filters, page, pageSize]);

    /** 删除结果：失败项保留选中以便重试；全部成功才退出多选 */
    const finishBatchDelete = (summary: BatchRunSummary) => {
        fetchItems();
        if (summary.cancelled) {
            toast.info(t.notebook.batchCancelled);
            setSelectedIds(new Set(summary.failed));
            return;
        }
        if (summary.failed.length > 0) {
            toast.warning(t.notebook.batchDeletePartial
                .replace("{deleted}", String(summary.deleted))
                .replace("{failed}", String(summary.failed.length)));
            setSelectedIds(new Set(summary.failed));
            return;
        }
        toast.success(t.notebook?.batchDeleteSuccess || "Deleted successfully");
        setIsSelectMode(false);
        setSelectedIds(new Set());
        deleteRunner.reset();
    };

    const handleBatchDelete = async () => {
        if (selectedIds.size === 0) return;

        const confirmMsg = (t.notebook?.confirmBatchDelete || "Delete {count} items?").replace("{count}", selectedIds.size.toString());
        if (!(await confirmDialog(confirmMsg, { destructive: true }))) return;

        try {
            const summary = await deleteRunner.run(Array.from(selectedIds), (chunk, signal) => apiClient.post<BatchChunkResult>(
                "/api/error-items/batch-delete",
                { ids: chunk },
                { signal },
            ));
            finishBatchDelete(summary);
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Batch delete failed', { error });
            toast.error(t.common?.messages?.deleteFailed || "Delete failed");
        }
    };

    const handleDeleteRetry = async () => {
        try {
            const summary = await deleteRunner.retry();
            if (summary) finishBatchDelete(summary);
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Batch delete retry failed', { error });
            toast.error(t.common?.messages?.deleteFailed || "Delete failed");
        }
    };

    /** 全选当前筛选结果：只取 id，选中后可跨页批量编辑、移动、删除或导出 */
    const handleSelectAll = async () => {
        try {
            const params = buildErrorListParams(filters);
            params.append("idsOnly", "true");
            const response = await apiClient.get<{ ids: string[]; total: number; truncated: boolean }>(
                `/api/error-items/list?${params.toString()}`,
            );
            setSelectedIds(new Set(response.ids));
            toast.success(t.notebook.selectAllSuccess.replace("{count}", String(response.ids.length)));
            if (response.truncated) {
                toast.warning(t.notebook.selectAllTruncated.replace("{count}", String(response.ids.length)));
            }
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Select all failed', { error });
            toast.error(t.notebook.selectAllFailed);
        }
    };

    const handleBatchMoved = () => {
        setIsSelectMode(false);
        setSelectedIds(new Set());
        fetchItems();
    };

    /** 批量编辑后刷新卡片；保留选中状态，方便继续修改另一字段 */
    const handleBatchEdited = () => {
        fetchItems();
    };

    /** 输入完整短 ID 或流水号后回车，直接打开对应题目 */
    const submitSearch = async (value: string) => {
        if (!value) return;
        const seqNo = parseSeqNoQuery(value);
        if (!isShortId(value) && seqNo === null) return;
        const id = await locateByShortId(seqNo !== null ? String(seqNo) : value);
        if (id) router.push(`/error-items/${id}`);
        else toast.info(t.shortId.notFound);
    };

    const changePageSize = (value: number) => {
        setPageSize(value);
        setPage(1);
        try {
            window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(value));
        } catch {
            // 无痕模式等无法写入时只在本次生效
        }
    };

    // 读取本机保存的常用筛选视图
    useEffect(() => {
        if (typeof window === "undefined") return;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 本地存储只能在客户端挂载后读取，避免与服务端渲染结果不一致
        setSavedViews(readSavedFilterViews(window.localStorage));
    }, []);

    // 返回列表时恢复上次的筛选、页码、锚点题目与滚动位置
    useEffect(() => {
        if (typeof window === "undefined") return;
        if (!hasInitialUrlFilters) {
            const saved = readListPosition(window.sessionStorage, scopeKey);
            if (saved) {
                lastItemIdRef.current = saved.itemId;
                if (saved.itemId || saved.scrollY > 0) {
                    pendingRestoreRef.current = { itemId: saved.itemId, scrollY: saved.scrollY };
                }
                restoringPositionRef.current = true;
                // eslint-disable-next-line react-hooks/set-state-in-effect -- 恢复上次浏览位置，数据请求在恢复后的状态上执行
                applyFilters(saved.filters);
                setPage(saved.page);
            }
        }
        setPositionHydrated(true);
    }, [scopeKey, applyFilters, hasInitialUrlFilters]);

    // 滚动时节流保存当前位置，不再依赖易被路由重置归零的 unmount cleanup
    useThrottledScrollSaver(positionHydrated && !loading, (scrollY) => {
        if (pendingRestoreRef.current !== null) return;
        writeListPosition(window.sessionStorage, scopeKey, {
            page: pageRef.current,
            scrollY,
            filters: filtersRef.current,
            itemId: lastItemIdRef.current,
        });
    });

    // 恢复完成后，页码或筛选变化时立即记录（并清除旧页的题目锚点），避免误写恢复前的 scrollY=0
    const prevSavedStateRef = useRef<{ page: number; filters: ErrorListFilters } | null>(null);
    useEffect(() => {
        if (typeof window === "undefined" || !positionHydrated) return;
        if (pendingRestoreRef.current !== null) {
            prevSavedStateRef.current = { page, filters };
            return;
        }
        const prev = prevSavedStateRef.current;
        const changed = prev !== null && (prev.page !== page || prev.filters !== filters);
        prevSavedStateRef.current = { page, filters };
        if (changed) {
            lastItemIdRef.current = undefined;
            writeListPosition(window.sessionStorage, scopeKey, { page, scrollY: window.scrollY, filters });
        }
    }, [page, filters, scopeKey, positionHydrated]);

    // 点击卡片进入详情前同步落盘锚点题目 ID 与连续核对队列
    const handleOpenDetail = useCallback((itemId: string) => {
        if (typeof window === "undefined") return;
        lastItemIdRef.current = itemId;
        writeListPosition(window.sessionStorage, scopeKey, {
            page: pageRef.current,
            scrollY: window.scrollY,
            filters: filtersRef.current,
            itemId,
        });
        writeReviewQueue(window.sessionStorage, {
            kind: "error-item",
            returnHref: pathname,
            positionKey: scopeKey,
            ids: items.map((entry) => entry.id),
        });
    }, [items, pathname, scopeKey]);

    // 目标页数据加载完成后恢复锚点题目位置并高亮提示；找不到题目时降级回滚到 scrollY
    useEffect(() => {
        if (!positionHydrated || loading || pendingRestoreRef.current === null) return;
        const target = pendingRestoreRef.current;
        pendingRestoreRef.current = null;
        return scheduleReturnScroll(target, triggerHighlight);
    }, [positionHydrated, loading, items, triggerHighlight]);

    // 追踪筛选条件是否变化（用于判断是否需要重置页码）
    const prevFiltersRef = useRef(filters);

    useEffect(() => {
        if (!positionHydrated) return;
        const filtersChanged = prevFiltersRef.current !== filters;
        prevFiltersRef.current = filters;

        if (filtersChanged) {
            if (page !== 1) {
                if (restoringPositionRef.current) {
                    // 恢复上次位置时保留页码，只清除标记；后续普通筛选变化仍会重置
                    restoringPositionRef.current = false;
                } else {
                    // 筛选条件变化且不在第一页，重置到第一页（会再次触发此 effect）
                    setPage(1);
                    return;
                }
            } else {
                // 恢复的筛选已生效且页码为 1，清除标记，之后普通筛选变化照常重置
                restoringPositionRef.current = false;
            }
        }

        fetchItems();
    }, [page, filters, fetchItems, positionHydrated]);

    const saveSavedView = (name: string) => {
        const view = createSavedFilterView(name, filters, savedViews);
        const next = mergeSavedFilterView(savedViews, view);
        setSavedViews(next);
        writeSavedFilterViews(window.localStorage, next);
        toast.success(t.notebook.savedFiltersSaved);
    };

    const deleteSavedView = (id: string) => {
        const next = removeSavedFilterView(savedViews, id);
        setSavedViews(next);
        writeSavedFilterViews(window.localStorage, next);
        toast.success(t.notebook.savedFiltersDeleted);
    };

    const deferRender = items.length > DEFERRED_RENDER_THRESHOLD;

    return (
        <div className={`space-y-6 ${isSelectMode ? "pb-40 sm:pb-24" : ""}`}>
            <ErrorListToolbar
                search={search}
                onSearchChange={setSearch}
                onSearchSubmit={submitSearch}
                mastery={masteryFilter}
                timeRange={timeFilter}
                onMasteryChange={setMasteryFilter}
                onTimeRangeChange={setTimeFilter}
                filters={filters}
                onPrint={() => router.push(`/print-preview?${buildErrorListParams(filters).toString()}`)}
                selectMode={isSelectMode}
                onToggleSelectMode={toggleSelectMode}
                readOnly={readOnly}
                onOpenMobileFilters={() => setMobileFiltersOpen(true)}
                savedViews={savedViews}
                onApplySavedView={applyFilters}
                onSaveSavedView={saveSavedView}
                onDeleteSavedView={deleteSavedView}
                pageSize={pageSize}
                onPageSizeChange={changePageSize}
            />

            {/* 筛选结果计数即时展示；启用筛选时给出数量与清除入口 */}
            <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">
                    {(activeFilterCount > 0 ? t.notebook.filteredTotal : t.notebooks.totalErrors).replace("{count}", String(total))}
                </span>
                {activeFilterCount > 0 && (
                    <>
                        <Badge variant="secondary" className="text-xs">
                            {t.notebook.activeFilters.replace("{count}", String(activeFilterCount))}
                        </Badge>
                        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={clearFilters}>
                            {t.notebook.clearFilters}
                        </Button>
                    </>
                )}
            </div>

            {/* 桌面内联高级筛选；移动端收进抽屉 */}
            <div className="hidden sm:block">
                <ErrorListFiltersPanel
                    gradeSemester={gradeFilter}
                    tag={selectedTag}
                    paperLevel={paperLevelFilter}
                    questionTypes={questionTypesFilter}
                    subjectName={subjectName}
                    tagSet={tagSet}
                    onKnowledgeChange={handleFilterChange}
                    onPaperLevelChange={setPaperLevelFilter}
                    onQuestionTypesChange={setQuestionTypesFilter}
                />
            </div>

            <MobileFilterSheet
                open={mobileFiltersOpen}
                onOpenChange={setMobileFiltersOpen}
                gradeSemester={gradeFilter}
                tag={selectedTag}
                paperLevel={paperLevelFilter}
                questionTypes={questionTypesFilter}
                subjectName={subjectName}
                tagSet={tagSet}
                onKnowledgeChange={handleFilterChange}
                onPaperLevelChange={setPaperLevelFilter}
                onQuestionTypesChange={setQuestionTypesFilter}
                onClearFilters={clearFilters}
            />

            {selectedTag && (
                <div className="flex items-center gap-2 p-3 bg-muted rounded-lg">
                    <span className="text-sm text-muted-foreground">
                        {t.filter.filteringByTag || "Filtering by tag"}:
                    </span>
                    <Badge variant="secondary" className="cursor-pointer" onClick={() => setSelectedTag(null)}>
                        {selectedTag}
                        <span className="ml-1 text-xs">×</span>
                    </Badge>
                </div>
            )}

            {!loading && loadError && (
                <LoadErrorState
                    title={t.notebook.loadErrorTitle}
                    description={t.notebook.loadErrorDesc}
                    retryLabel={t.notebook.loadErrorRetry}
                    onRetry={() => void fetchItems()}
                />
            )}

            {!loading && !loadError && items.length === 0 && (
                <EmptyState icon={Inbox} title={t.notebook.emptyList} description={t.notebook.emptyListHint} />
            )}

            {loading && items.length === 0 && (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {Array.from({ length: 6 }, (_, i) => (
                        <div key={i} className="h-44 animate-pulse rounded-2xl bg-muted" />
                    ))}
                </div>
            )}

            <div className={`grid gap-4 md:grid-cols-2 lg:grid-cols-3 transition-opacity ${loading ? "opacity-60" : ""}`}>
                {items.map((item) => (
                    <div key={item.id} data-return-item-id={item.id} className={deferRender ? "error-list-card" : undefined}>
                        <ErrorItemCard
                            item={item}
                            selectMode={isSelectMode}
                            selected={selectedIds.has(item.id)}
                            onToggleSelect={() => toggleSelectItem(item.id)}
                            selectedTag={selectedTag}
                            onTagClick={(tag) => setSelectedTag(selectedTag === tag ? null : tag)}
                            onOpenDetail={handleOpenDetail}
                            highlighted={highlightedId === item.id}
                        />
                    </div>
                ))}
            </div>

            <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} />

            {isSelectMode && (
                <ErrorListSelectionBar
                    selectedIds={[...selectedIds]}
                    deleting={deleteRunner.state.running}
                    onCancel={toggleSelectMode}
                    canDelete={canDelete}
                    onDelete={handleBatchDelete}
                    onMoved={handleBatchMoved}
                    onEdited={handleBatchEdited}
                    onSelectAll={handleSelectAll}
                    batchState={deleteRunner.state}
                    onCancelBatch={deleteRunner.cancel}
                    onRetryBatch={handleDeleteRetry}
                />
            )}
        </div>
    );
}
