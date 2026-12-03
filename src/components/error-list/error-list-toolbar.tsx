"use client";

import { GitCompareArrows, ListChecks, Printer, Search, SlidersHorizontal } from "lucide-react";
import { FilterMenu } from "@/components/error-list/filter-menu";
import { SavedFilterViewsMenu } from "@/components/error-list/saved-filter-views-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import { PAGE_SIZE_OPTIONS } from "@/lib/constants/pagination";
import type { SavedFilterView } from "@/lib/error-list/saved-filter-views";
import type { ErrorListFilters, TimeFilter } from "@/lib/error-list/error-list-filters";

interface ErrorListToolbarProps {
    search: string;
    onSearchChange: (value: string) => void;
    onSearchSubmit: (value: string) => void;
    mastery: ErrorListFilters["mastery"];
    timeRange: TimeFilter;
    onMasteryChange: (value: ErrorListFilters["mastery"]) => void;
    onTimeRangeChange: (value: TimeFilter) => void;
    filters: ErrorListFilters;
    onPrint: () => void;
    selectMode: boolean;
    onToggleSelectMode: () => void;
    /** 只读共享错题本：不显示相似度比较与多选 */
    readOnly?: boolean;
    onOpenMobileFilters: () => void;
    savedViews: SavedFilterView[];
    onApplySavedView: (filters: ErrorListFilters) => void;
    onSaveSavedView: (name: string) => void;
    onDeleteSavedView: (id: string) => void;
    pageSize: number;
    onPageSizeChange: (value: number) => void;
}

/** 列表顶部工具栏：搜索、筛选、常用视图、打印、多选与每页条数 */
export function ErrorListToolbar({
    search,
    onSearchChange,
    onSearchSubmit,
    mastery,
    timeRange,
    onMasteryChange,
    onTimeRangeChange,
    filters,
    onPrint,
    selectMode,
    onToggleSelectMode,
    readOnly = false,
    onOpenMobileFilters,
    savedViews,
    onApplySavedView,
    onSaveSavedView,
    onDeleteSavedView,
    pageSize,
    onPageSizeChange,
}: ErrorListToolbarProps) {
    const { t } = useLanguage();
    return (
        <div className="flex flex-col gap-3 lg:flex-row">
            <div className="relative w-full lg:flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                    placeholder={t.notebook.search}
                    title={t.shortId.searchHint}
                    className="h-10 rounded-xl bg-card pl-9"
                    value={search}
                    onChange={(event) => onSearchChange(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") onSearchSubmit(search.trim());
                    }}
                />
            </div>
            <div className="flex flex-wrap gap-2">
                <FilterMenu mastery={mastery} timeRange={timeRange} onMasteryChange={onMasteryChange} onTimeRangeChange={onTimeRangeChange} />
                <SavedFilterViewsMenu
                    views={savedViews}
                    filters={filters}
                    onApply={onApplySavedView}
                    onSave={onSaveSavedView}
                    onDelete={onDeleteSavedView}
                />
                <Button variant="outline" size="sm" className="h-10 sm:hidden" onClick={onOpenMobileFilters}>
                    <SlidersHorizontal className="mr-2 h-4 w-4" />
                    {t.notebook.filtersTitle}
                </Button>
                <Button variant="outline" size="sm" className="h-10" onClick={onPrint}>
                    <Printer className="mr-2 h-4 w-4" />
                    {t.notebook.exportPrint}
                </Button>
                {!readOnly && !selectMode && (
                    <Button variant="outline" size="sm" className="h-10" onClick={onToggleSelectMode}>
                        <GitCompareArrows className="mr-2 h-4 w-4" />
                        {t.questionSimilarity.title}
                    </Button>
                )}
                {!readOnly && (
                    <Button variant={selectMode ? "secondary" : "outline"} size="sm" className="h-10" onClick={onToggleSelectMode}>
                        <ListChecks className="mr-2 h-4 w-4" />
                        {selectMode ? t.notebook.cancelSelect : t.notebook.selectMode}
                    </Button>
                )}
                <div className="flex items-center gap-2 text-sm">
                    <span className="shrink-0 text-muted-foreground">{t.notebook.pageSize}</span>
                    <Select value={String(pageSize)} onValueChange={(value) => onPageSizeChange(Number(value))}>
                        <SelectTrigger className="h-10 w-20">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {PAGE_SIZE_OPTIONS.map((size) => (
                                <SelectItem key={size} value={String(size)}>{size}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            </div>
        </div>
    );
}
