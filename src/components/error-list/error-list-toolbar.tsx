"use client";

import { ListChecks, MoreHorizontal, Printer, Search, SlidersHorizontal, X } from "lucide-react";
import { FilterMenu } from "@/components/error-list/filter-menu";
import { SavedFilterViewsMenu } from "@/components/error-list/saved-filter-views-menu";
import { Badge } from "@/components/ui/badge";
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
    activeFilterCount: number;
    desktopFiltersOpen: boolean;
    onToggleDesktopFilters: () => void;
    onPrint: () => void;
    selectMode: boolean;
    onToggleSelectMode: () => void;
    /** 只读共享错题本：不显示多选 */
    readOnly?: boolean;
    /** 极简模式（如学生账号默认态）：隐藏批量、打印与视图管理 */
    simpleMode?: boolean;
    onOpenMobileFilters: () => void;
    savedViews: SavedFilterView[];
    onApplySavedView: (filters: ErrorListFilters) => void;
    onSaveSavedView: (name: string) => void;
    onDeleteSavedView: (id: string) => void;
    pageSize: number;
    onPageSizeChange: (value: number) => void;
}

/** 列表顶部工具栏：收敛为搜索、筛选与「更多」菜单，移除与多选重复的相似查重入口 */
export function ErrorListToolbar({
    search,
    onSearchChange,
    onSearchSubmit,
    mastery,
    timeRange,
    onMasteryChange,
    onTimeRangeChange,
    filters,
    activeFilterCount,
    desktopFiltersOpen,
    onToggleDesktopFilters,
    onPrint,
    selectMode,
    onToggleSelectMode,
    readOnly = false,
    simpleMode = false,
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
        <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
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
            <div className="flex shrink-0 items-center gap-2">
                {/* 桌面端：筛选展开按钮 +（非极简模式）打印与更多 */}
                <Button
                    variant={desktopFiltersOpen ? "secondary" : "outline"}
                    size="sm"
                    className="hidden h-10 sm:inline-flex"
                    onClick={onToggleDesktopFilters}
                    data-testid="desktop-filters-toggle"
                >
                    <SlidersHorizontal className="mr-1.5 h-4 w-4" />
                    {t.notebook.filtersTitle}
                    {activeFilterCount > 0 && (
                        <Badge variant="secondary" className="ml-1.5 h-5 px-1.5 text-[11px]">{activeFilterCount}</Badge>
                    )}
                </Button>
                {/* 移动端：与搜索框同行靠右的纯图标筛选按钮 */}
                <Button
                    variant={activeFilterCount > 0 ? "secondary" : "outline"}
                    size="icon"
                    className="relative h-10 w-10 shrink-0 rounded-xl sm:hidden"
                    onClick={onOpenMobileFilters}
                    aria-label={t.notebook.filtersTitle}
                    title={t.notebook.filtersTitle}
                    data-testid="mobile-filters-toggle"
                >
                    <SlidersHorizontal className="h-4 w-4" />
                    {activeFilterCount > 0 && (
                        <Badge
                            variant="default"
                            aria-hidden="true"
                            className="pointer-events-none absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none"
                        >
                            {activeFilterCount}
                        </Badge>
                    )}
                </Button>

                {!simpleMode && (
                    <>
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
                                <Printer className="mr-1.5 h-4 w-4" />
                                {t.notebook.exportPrint}
                            </Button>
                            {!readOnly && selectMode && (
                                <Button variant="secondary" size="sm" className="h-10" onClick={onToggleSelectMode}>
                                    <ListChecks className="mr-1.5 h-4 w-4" />
                                    {t.notebook.cancelSelect}
                                </Button>
                            )}
                        </div>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="sm" className="h-10" aria-label={t.notebook.moreActions}>
                                    <MoreHorizontal className="h-4 w-4 sm:mr-1.5" />
                                    <span className="hidden sm:inline">{t.notebook.moreActions}</span>
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-56">
                                <DropdownMenuItem onClick={onPrint} className="lg:hidden">
                                    <Printer className="mr-2 h-4 w-4" />
                                    {t.notebook.exportPrint}
                                </DropdownMenuItem>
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
                    </>
                )}
            </div>
        </div>
    );
}
