"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { clampPage, MAX_VISIBLE_PAGES } from "@/lib/constants/pagination";

interface PaginationProps {
    page: number;
    totalPages: number;
    onPageChange: (page: number) => void;
    total?: number;
    pageSize?: number;
    /** 是否显示「显示 x-y / 共 z」汇总；顶部紧凑分页器可关闭后右对齐 */
    showSummary?: boolean;
}

export function Pagination({
    page,
    totalPages,
    onPageChange,
    total,
    pageSize,
    showSummary = true,
}: PaginationProps) {
    const { t } = useLanguage();
    const [jumpValue, setJumpValue] = useState(String(page));

    // 页码由外部按钮或跳转改变时同步输入框
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 输入框跟随外部页码变化，用户输入时不触发
        setJumpValue(String(page));
    }, [page]);

    if (totalPages <= 1) return null;

    const canGoPrev = page > 1;
    const canGoNext = page < totalPages;

    const jumpToPage = () => {
        const target = clampPage(Number(jumpValue), totalPages, page);
        setJumpValue(String(target));
        onPageChange(target);
    };

    // 生成页码按钮（最多显示 MAX_VISIBLE_PAGES 个）
    const getPageNumbers = () => {
        const pages: (number | "ellipsis")[] = [];

        if (totalPages <= MAX_VISIBLE_PAGES) {
            for (let i = 1; i <= totalPages; i++) pages.push(i);
        } else {
            // 始终显示第一页
            pages.push(1);

            if (page > 3) pages.push("ellipsis");

            // 中间页码
            const start = Math.max(2, page - 1);
            const end = Math.min(totalPages - 1, page + 1);
            for (let i = start; i <= end; i++) pages.push(i);

            if (page < totalPages - 2) pages.push("ellipsis");

            // 始终显示最后一页
            pages.push(totalPages);
        }

        return pages;
    };

    const pageNumbers = getPageNumbers();

    return (
        <div className={`flex flex-col sm:flex-row items-center gap-4 py-4 ${showSummary ? "justify-between" : "justify-end"}`}>
            {showSummary && total !== undefined && pageSize !== undefined && (
                <div className="text-sm text-muted-foreground order-2 sm:order-1">
                    {(t.pagination?.showing || "Showing {start}-{end} of {total}")
                        .replace("{start}", ((page - 1) * pageSize + 1).toString())
                        .replace("{end}", Math.min(page * pageSize, total).toString())
                        .replace("{total}", total.toString())}
                </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-1 order-1 sm:order-2">
                {/* 首页 */}
                <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 sm:h-8 sm:w-8"
                    onClick={() => onPageChange(1)}
                    disabled={!canGoPrev}
                    title={t.pagination?.first || "First page"}
                >
                    <ChevronsLeft className="h-4 w-4" />
                </Button>

                {/* 上一页 */}
                <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 sm:h-8 sm:w-8"
                    onClick={() => onPageChange(page - 1)}
                    disabled={!canGoPrev}
                    title={t.pagination?.prev || "Previous page"}
                >
                    <ChevronLeft className="h-4 w-4" />
                </Button>

                {/* 页码 */}
                <div className="hidden sm:flex items-center gap-1">
                    {pageNumbers.map((pageNum, idx) =>
                        pageNum === "ellipsis" ? (
                            <span key={`ellipsis-${idx}`} className="px-2 text-muted-foreground">
                                ...
                            </span>
                        ) : (
                            <Button
                                key={pageNum}
                                variant={pageNum === page ? "default" : "outline"}
                                size="icon"
                                className="h-8 w-8"
                                onClick={() => onPageChange(pageNum)}
                            >
                                {pageNum}
                            </Button>
                        )
                    )}
                </div>

                {/* 移动端显示当前页/总页数 */}
                <span className="sm:hidden text-sm px-2">
                    {page} / {totalPages}
                </span>

                {/* 页码多时提供直接跳页，手机与桌面均可见 */}
                {totalPages > MAX_VISIBLE_PAGES && (
                    <div className="flex items-center gap-1 ml-1">
                        <span className="text-xs text-muted-foreground">{t.pagination.jumpTo}</span>
                        <Input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={totalPages}
                            value={jumpValue}
                            aria-label={t.pagination.jumpTo}
                            className="h-9 w-16 px-2 text-center sm:h-8"
                            onChange={(event) => setJumpValue(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") jumpToPage();
                            }}
                        />
                        <Button variant="outline" size="sm" className="h-9 px-2 sm:h-8" onClick={jumpToPage}>
                            {t.pagination.jumpGo}
                        </Button>
                    </div>
                )}

                {/* 下一页 */}
                <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 sm:h-8 sm:w-8"
                    onClick={() => onPageChange(page + 1)}
                    disabled={!canGoNext}
                    title={t.pagination?.next || "Next page"}
                >
                    <ChevronRight className="h-4 w-4" />
                </Button>

                {/* 末页 */}
                <Button
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 sm:h-8 sm:w-8"
                    onClick={() => onPageChange(totalPages)}
                    disabled={!canGoNext}
                    title={t.pagination?.last || "Last page"}
                >
                    <ChevronsRight className="h-4 w-4" />
                </Button>
            </div>
        </div>
    );
}
