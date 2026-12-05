"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CalendarCheck, ListOrdered, Loader2, RefreshCw } from "lucide-react";
import { ErrorItemCard } from "@/components/error-list/error-item-card";
import { ReviewSession } from "@/components/review/review-session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { apiClient } from "@/lib/api-client";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants/pagination";
import { formatDateTime, getDayRange } from "@/lib/date-time";
import { frontendLogger } from "@/lib/frontend-logger";
import { usePageTitle } from "@/lib/page-title";
import { REVIEW_INTERVALS } from "@/lib/review-schedule";
import type { DueReviewItem, PaginatedResponse } from "@/types/api";

/** 页码保存在 ?page= 中，翻页后返回或刷新仍停留在当前页 */
function parsePage(value: string | null): number {
    const page = Number(value);
    return Number.isInteger(page) && page > 0 ? page : 1;
}

/** 夹紧本轮顺序复习题数到 1–50；无效值回落到默认 10 道 */
function parseSessionLimit(value: string | null): number {
    const parsed = Number.parseInt(value ?? "", 10);
    return Number.isFinite(parsed) ? Math.min(50, Math.max(1, parsed)) : 10;
}

function ReviewContent() {
    const { t } = useLanguage();
    const { timeZone } = useTimeZone();
    usePageTitle(t.review.title);
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const page = parsePage(searchParams.get("page"));
    const urlSession = searchParams.get("session") === "1";
    const urlLimit = searchParams.get("limit");
    const urlItemId = searchParams.get("itemId");
    const [data, setData] = useState<PaginatedResponse<DueReviewItem> | null>(null);
    const [sessionActive, setSessionActive] = useState(urlSession);
    /** 顺序复习前先选择本轮题数，默认 10 道，上限 50 */
    const [pickerOpen, setPickerOpen] = useState(false);
    const [limitInput, setLimitInput] = useState(urlLimit ? String(parseSessionLimit(urlLimit)) : "10");
    const [sessionLimit, setSessionLimit] = useState(parseSessionLimit(urlLimit));
    const [sessionInitialItemId, setSessionInitialItemId] = useState<string | null>(urlItemId);
    /** 首次请求失败时展示错误与重试，避免永久停留在骨架屏 */
    const [loadError, setLoadError] = useState(false);

    const fetchDue = useCallback(async (targetPage: number) => {
        setLoadError(false);
        try {
            const result = await apiClient.get<PaginatedResponse<DueReviewItem>>(`/api/review/due?page=${targetPage}&pageSize=${DEFAULT_PAGE_SIZE}`);
            setData(result);
        } catch (error) {
            setLoadError(true);
            frontendLogger.error('[Review]', 'Failed to fetch due reviews', { error });
        }
    }, [setData]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入页面或翻页时加载，请求完成后更新结果
        fetchDue(page);
    }, [page, fetchDue]);

    const changePage = (targetPage: number) => {
        const params = new URLSearchParams(searchParams.toString());
        if (targetPage === 1) params.delete("page");
        else params.set("page", String(targetPage));
        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    };

    // 结束顺序复习后刷新当前页，掌握状态与到期时间已由服务端更新
    const closeSession = () => {
        setSessionActive(false);
        setSessionInitialItemId(null);
        const params = new URLSearchParams(searchParams.toString());
        params.delete("session");
        params.delete("limit");
        params.delete("itemId");
        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
        void fetchDue(page);
    };

    /** 夹紧到 1–50；非数字回落到默认 10 道 */
    const startSession = () => {
        const count = parseSessionLimit(limitInput);
        setSessionLimit(count);
        setSessionInitialItemId(null);
        setPickerOpen(false);
        setSessionActive(true);
        const params = new URLSearchParams(searchParams.toString());
        params.set("session", "1");
        params.set("limit", String(count));
        params.delete("itemId");
        router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    };

    const todayStart = getDayRange(new Date(), timeZone).start;
    const dueLabel = (item: DueReviewItem) => {
        const date = formatDateTime(item.nextReviewAt, "MM/dd", timeZone);
        return new Date(item.nextReviewAt) < todayStart
            ? t.review.overdue.replace("{date}", date)
            : t.review.dueOn.replace("{date}", date);
    };

    const hasDue = !!data && data.total > 0;

    /** 复习卡片的知识点标签跳转到所属错题本，并按标签筛选 */
    const openTag = (item: DueReviewItem, tag: string) => {
        const query = `tag=${encodeURIComponent(tag)}`;
        router.push(item.subjectId ? `/notebooks/${item.subjectId}?${query}` : `/notebooks?${query}`);
    };

    return (
        <>
            <PageHeader
                title={t.review.title}
                description={t.review.desc}
                actions={hasDue && (
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-medium text-primary">
                            {t.review.dueCount.replace("{count}", String(data.total))}
                        </span>
                        {sessionActive ? (
                            <Button variant="outline" size="sm" onClick={closeSession}>
                                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                                {t.review.sessionBack}
                            </Button>
                        ) : (
                            <Button size="sm" onClick={() => setPickerOpen(true)}>
                                <ListOrdered className="mr-1.5 h-3.5 w-3.5" />
                                {t.review.sessionStart}
                            </Button>
                        )}
                    </div>
                )}
            />

            {/* 顶部页码：方便从当前页直接跳到其他页 */}
            {!sessionActive && data && data.total > 0 && (
                <Pagination
                    page={page}
                    totalPages={data.totalPages}
                    total={data.total}
                    pageSize={data.pageSize}
                    onPageChange={changePage}
                    showSummary={false}
                />
            )}

            <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t.review.sessionPickTitle}</DialogTitle>
                        <DialogDescription>{t.review.sessionPickDesc}</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="review-limit">{t.review.sessionPickCount}</Label>
                        <Input
                            id="review-limit"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={50}
                            value={limitInput}
                            onChange={(event) => setLimitInput(event.target.value)}
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setPickerOpen(false)}>{t.review.sessionPickCancel}</Button>
                        <Button onClick={startSession}>{t.review.sessionPickStart}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {sessionActive && hasDue ? (
                <ReviewSession onClose={closeSession} limit={sessionLimit} initialItemId={sessionInitialItemId} />
            ) : (
                <>
                    {!data && loadError && (
                        <LoadErrorState
                            title={t.review.loadErrorTitle}
                            description={t.review.loadErrorDesc}
                            retryLabel={t.review.loadErrorRetry}
                            onRetry={() => void fetchDue(page)}
                        />
                    )}

                    {!data && !loadError && (
                        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                            {Array.from({ length: 6 }, (_, i) => (
                                <div key={i} className="h-52 animate-pulse rounded-2xl bg-muted" />
                            ))}
                        </div>
                    )}

                    {data && data.total === 0 && (
                        <EmptyState icon={CalendarCheck} title={t.review.empty} description={t.review.emptyHint} />
                    )}

                    {data && data.items.length > 0 && (
                        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                            {data.items.map((item) => (
                                <div key={item.id} className="flex flex-col gap-2">
                                    <div className="flex-1">
                                        <ErrorItemCard item={item} selectMode={false} selected={false} onToggleSelect={() => {}} selectedTag={null} onTagClick={(tag) => openTag(item, tag)} />
                                    </div>
                                    <div className="flex items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
                                        <span>
                                            {dueLabel(item)} · {t.review.round.replace("{round}", String(item.reviewStage + 1)).replace("{total}", String(REVIEW_INTERVALS.length))}
                                        </span>
                                        <Link href={`/practice?id=${item.id}`}>
                                            <Button variant="outline" size="sm" className="h-8">
                                                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                                {t.review.practice}
                                            </Button>
                                        </Link>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {data && (
                        <Pagination
                            page={page}
                            totalPages={data.totalPages}
                            total={data.total}
                            pageSize={data.pageSize}
                            onPageChange={changePage}
                        />
                    )}
                </>
            )}
        </>
    );
}

export default function ReviewPage() {
    return (
        <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
            <Suspense fallback={
                <div className="flex justify-center p-8">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
            }>
                <ReviewContent />
            </Suspense>
        </main>
    );
}
