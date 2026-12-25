"use client";

import { useState } from "react";
import Link from "next/link";
import { Inbox } from "lucide-react";
import { ErrorItemCard } from "@/components/error-list/error-item-card";
import { ErrorListFiltersPanel } from "@/components/error-list/error-list-filters-panel";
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
import { toast } from "@/lib/feedback";
import { DEFERRED_RENDER_THRESHOLD } from "@/lib/constants/pagination";
import { buildErrorListParams } from "@/lib/error-list/error-list-filters";
import type { ErrorListFilters } from "@/lib/error-list/error-list-filters";
import type { UseErrorListBatchResult } from "@/lib/hooks/use-error-list-batch";
import type { UseErrorListFiltersResult } from "@/lib/hooks/use-error-list-filters";
import type { UseErrorListPositionResult } from "@/lib/hooks/use-error-list-position";

interface ErrorListViewProps {
    filters: UseErrorListFiltersResult;
    position: UseErrorListPositionResult;
    batch: UseErrorListBatchResult;
    subjectName?: string;
    tagSet: string;
    readOnly: boolean;
    canDelete: boolean;
    /** 学生极简模式：隐藏多选、打印等管理入口 */
    simpleMode?: boolean;
    /** 输入短 ID/流水号后打开题目 */
    onSearchSubmit: (value: string) => void | Promise<void>;
    /** 用当前筛选参数打开打印预览 */
    onPrint: (params: URLSearchParams) => void;
}

/** 错题列表的渲染层：快捷状态胶囊、按需展开的高级筛选、卡片网格与分页 */
export function ErrorListView({
    filters,
    position,
    batch,
    subjectName,
    tagSet,
    readOnly,
    canDelete,
    simpleMode = false,
    onSearchSubmit,
    onPrint,
}: ErrorListViewProps) {
    const { t } = useLanguage();
    const [desktopFiltersOpen, setDesktopFiltersOpen] = useState(false);
    const {
        search, setSearch, masteryFilter, setMasteryFilter, timeFilter, setTimeFilter,
        gradeFilter, paperLevelFilter, setPaperLevelFilter,
        questionTypesFilter, setQuestionTypesFilter, selectedTag, setSelectedTag,
        filters: listFilters, activeFilterCount, applyFilters, handleFilterChange, clearFilters,
        savedViews, saveSavedView, deleteSavedView, mobileFiltersOpen, setMobileFiltersOpen,
    } = filters;
    const {
        items, loading, loadError, total, totalPages, page, setPage, pageSize,
        changePageSize, fetchItems, highlightedId, handleOpenDetail,
    } = position;
    const {
        isSelectMode, selectedIds, deleteRunner, toggleSelectMode, toggleSelectItem,
        handleBatchDelete, handleDeleteRetry, handleSelectAll, handleBatchMoved, handleBatchEdited,
    } = batch;
    const deferRender = items.length > DEFERRED_RENDER_THRESHOLD;

    const handleToggleMastered = async (itemId: string, mastered: boolean) => {
        try {
            await apiClient.patch(`/api/error-items/${itemId}/mastery`, { mastered });
            toast.success(mastered ? t.mastery.markedMasteredToast : t.mastery.unmarkedMasteredToast);
            await fetchItems();
        } catch {
            toast.error(t.mastery.toggleMasteredFailed);
        }
    };

    const quickMasteryOptions: { value: ErrorListFilters["mastery"]; label: string }[] = [
        { value: "all", label: t.filter.all },
        { value: "new", label: t.filter.review },
        { value: "reviewing", label: t.filter.reviewing },
        { value: "mastered", label: t.filter.mastered },
    ];

    return (
        <div className={`space-y-4 sm:space-y-5 ${isSelectMode ? "pb-40 sm:pb-24" : ""}`}>
            <ErrorListToolbar
                search={search}
                onSearchChange={setSearch}
                onSearchSubmit={onSearchSubmit}
                mastery={masteryFilter}
                timeRange={timeFilter}
                onMasteryChange={setMasteryFilter}
                onTimeRangeChange={setTimeFilter}
                filters={listFilters}
                activeFilterCount={activeFilterCount}
                desktopFiltersOpen={desktopFiltersOpen}
                onToggleDesktopFilters={() => setDesktopFiltersOpen((open) => !open)}
                onPrint={() => onPrint(buildErrorListParams(listFilters))}
                selectMode={isSelectMode}
                onToggleSelectMode={toggleSelectMode}
                readOnly={readOnly}
                simpleMode={simpleMode}
                onOpenMobileFilters={() => setMobileFiltersOpen(true)}
                savedViews={savedViews}
                onApplySavedView={applyFilters}
                onSaveSavedView={saveSavedView}
                onDeleteSavedView={deleteSavedView}
                pageSize={pageSize}
                onPageSizeChange={changePageSize}
            />

            {/* 快捷掌握状态切换胶囊：一键筛选，无需打开多级菜单 */}
            <div className="flex flex-wrap items-center gap-1.5" data-testid="quick-mastery-pills">
                {quickMasteryOptions.map((option) => (
                    <Button
                        key={option.value}
                        type="button"
                        variant={masteryFilter === option.value ? "default" : "secondary"}
                        size="sm"
                        className="h-7 rounded-full px-3 text-xs"
                        onClick={() => setMasteryFilter(option.value)}
                    >
                        {option.label}
                    </Button>
                ))}
                {activeFilterCount > 0 && (
                    <Button variant="ghost" size="sm" className="ml-auto h-7 px-2 text-xs text-muted-foreground" onClick={clearFilters}>
                        {t.notebook.clearFilters}
                    </Button>
                )}
            </div>

            {/* 仅在启用筛选时展示筛选结果计数 */}
            {activeFilterCount > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-muted-foreground">
                        {t.notebook.filteredTotal.replace("{count}", String(total))}
                    </span>
                    <Badge variant="secondary" className="text-xs">
                        {t.notebook.activeFilters.replace("{count}", String(activeFilterCount))}
                    </Badge>
                </div>
            )}

            {/* 桌面端高级筛选默认折叠，点击工具栏「筛选」按需展开 */}
            {desktopFiltersOpen && (
                <div className="hidden rounded-xl border bg-muted/20 p-4 sm:block">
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
            )}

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
                <div className="flex items-center gap-2 rounded-lg bg-muted p-3">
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
                activeFilterCount > 0 || Boolean(search.trim()) || Boolean(selectedTag) ? (
                    <EmptyState
                        icon={Inbox}
                        title={t.notebook.emptyFilteredTitle}
                        description={t.notebook.emptyFilteredDesc}
                        action={(
                            <Button
                                type="button"
                                variant="outline"
                                data-testid="empty-clear-filters"
                                onClick={clearFilters}
                            >
                                {t.notebook.clearFilters}
                            </Button>
                        )}
                    />
                ) : (
                    <EmptyState
                        icon={Inbox}
                        title={t.notebook.emptyList}
                        description={t.notebook.emptyListHint}
                        action={!readOnly ? (
                            <Button asChild data-testid="empty-add-first-question">
                                <Link href={listFilters.subjectId ? `/?notebook=${listFilters.subjectId}` : "/"}>
                                    {t.notebook.addFirstQuestion}
                                </Link>
                            </Button>
                        ) : undefined}
                    />
                )
            )}

            {loading && items.length === 0 && (
                <div className="grid gap-3 sm:gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {Array.from({ length: 6 }, (_, i) => (
                        <div key={i} className="h-36 animate-pulse rounded-2xl bg-muted sm:h-44" />
                    ))}
                </div>
            )}

            <div className={`grid gap-3 sm:gap-4 md:grid-cols-2 lg:grid-cols-3 transition-opacity ${loading ? "opacity-60" : ""}`}>
                {items.map((item) => (
                    <div key={item.id} data-return-item-id={item.id} className={deferRender ? "error-list-card h-full" : "h-full"}>
                        <ErrorItemCard
                            item={item}
                            selectMode={isSelectMode}
                            selected={selectedIds.has(item.id)}
                            onToggleSelect={() => toggleSelectItem(item.id)}
                            selectedTag={selectedTag}
                            onTagClick={(tag) => setSelectedTag(selectedTag === tag ? null : tag)}
                            onOpenDetail={handleOpenDetail}
                            onToggleMastered={!readOnly ? handleToggleMastered : undefined}
                            highlighted={highlightedId === item.id}
                        />
                    </div>
                ))}
            </div>

            <Pagination page={page} totalPages={totalPages} total={total} pageSize={pageSize} onPageChange={setPage} />

            {isSelectMode && (
                <ErrorListSelectionBar
                    selectedIds={[...selectedIds]}
                    simpleMode={simpleMode}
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
