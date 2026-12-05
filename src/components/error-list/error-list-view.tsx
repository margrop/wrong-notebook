"use client";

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
import { DEFERRED_RENDER_THRESHOLD } from "@/lib/constants/pagination";
import { buildErrorListParams } from "@/lib/error-list/error-list-filters";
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
    /** 输入短 ID/流水号后打开题目 */
    onSearchSubmit: (value: string) => void | Promise<void>;
    /** 用当前筛选参数打开打印预览 */
    onPrint: (params: URLSearchParams) => void;
}

/** 错题列表的渲染层：筛选面板、结果计数、卡片网格、分页与批量操作栏 */
export function ErrorListView({ filters, position, batch, subjectName, tagSet, readOnly, canDelete, onSearchSubmit, onPrint }: ErrorListViewProps) {
    const { t } = useLanguage();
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

    return (
        <div className={`space-y-6 ${isSelectMode ? "pb-40 sm:pb-24" : ""}`}>
            <ErrorListToolbar
                search={search}
                onSearchChange={setSearch}
                onSearchSubmit={onSearchSubmit}
                mastery={masteryFilter}
                timeRange={timeFilter}
                onMasteryChange={setMasteryFilter}
                onTimeRangeChange={setTimeFilter}
                filters={listFilters}
                onPrint={() => onPrint(buildErrorListParams(listFilters))}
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
                    <div key={item.id} data-return-item-id={item.id} className={deferRender ? "error-list-card h-full" : "h-full"}>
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
