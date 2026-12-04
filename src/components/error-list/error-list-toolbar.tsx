"use client";

import { GitCompareArrows, ListChecks, MoreHorizontal, Printer, Search, SlidersHorizontal, X } from "lucide-react";
import { FilterMenu } from "@/components/error-list/filter-menu";
import { SavedFilterViewsMenu } from "@/components/error-list/saved-filter-views-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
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
                    className="h-10 rounded-xl bg-card pl-9 pr-9"
                    value={search}
                    onChange={(event) => onSearchChange(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") onSearchSubmit(search.trim());
                    }}
                />
                {search && (
                    <button
                        type="button"
                        aria-label={t.notebook.clearSearch}
                        title={t.notebook.clearSearch}
                        onClick={() => {
                            onSearchChange("");
                            onSearchSubmit("");
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                        <X className="h-4 w-4" />
                    </button>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
                {/* 桌面内联工具栏；手机收成「筛选」与「更多」两个入口 */}
                <div className="hidden items-center gap-2 lg:flex">
                    <FilterMenu mastery={mastery} timeRange={timeRange} onMasteryChange={onMasteryChange} onTimeRangeChange={onTimeRangeChange} />
                    <SavedFilterViewsMenu
                        views={savedViews}
                        filters={filters}
                        onApply={onApplySavedView}
                        onSave={onSaveSavedView}
                        onDelete={onDeleteSavedView}
                    />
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
                <Button variant="outline" size="sm" className="h-10 lg:hidden" onClick={onOpenMobileFilters}>
                    <SlidersHorizontal className="mr-2 h-4 w-4" />
                    {t.notebook.filtersTitle}
                </Button>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" className="h-10 lg:hidden">
                            <MoreHorizontal className="mr-2 h-4 w-4" />
                            {t.notebook.moreActions}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuItem onClick={onPrint}>
                            <Printer className="mr-2 h-4 w-4" />
                            {t.notebook.exportPrint}
                        </DropdownMenuItem>
                        {!readOnly && !selectMode && (
                            <DropdownMenuItem onClick={onToggleSelectMode}>
                                <GitCompareArrows className="mr-2 h-4 w-4" />
                                {t.questionSimilarity.title}
                            </DropdownMenuItem>
                        )}
                        {!readOnly && (
                            <DropdownMenuItem onClick={onToggleSelectMode}>
                                <ListChecks className="mr-2 h-4 w-4" />
                                {selectMode ? t.notebook.cancelSelect : t.notebook.selectMode}
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel>{t.notebook.pageSize}</DropdownMenuLabel>
                        <div className="px-2 pb-2">
                            <Select value={String(pageSize)} onValueChange={(value) => onPageSizeChange(Number(value))}>
                                <SelectTrigger className="h-9 w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {PAGE_SIZE_OPTIONS.map((size) => (
                                        <SelectItem key={size} value={String(size)}>{size}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
        </div>
    );
}
