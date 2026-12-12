"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CalendarCheck, ListOrdered, Printer, RefreshCw, Sparkles } from "lucide-react";
import { ErrorItemCard } from "@/components/error-list/error-item-card";
import { PracticeHistory } from "@/components/practice/practice-history";
import { ReviewSession } from "@/components/review/review-session";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadErrorState } from "@/components/ui/load-error-state";
import { Pagination } from "@/components/ui/pagination";
import { useLanguage } from "@/contexts/LanguageContext";
import { useNotebookWorkspace } from "@/contexts/NotebookWorkspaceContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { apiClient } from "@/lib/api-client";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants/pagination";
import { formatDateTime, getDayRange } from "@/lib/date-time";
import { frontendLogger } from "@/lib/frontend-logger";
import { REVIEW_INTERVALS } from "@/lib/review-schedule";
import { cn } from "@/lib/utils";
import type { DueReviewItem, PaginatedResponse } from "@/types/api";

type StudyMode = "review" | "practice";

function parsePage(value: string | null): number {
    const page = Number(value);
    return Number.isInteger(page) && page > 0 ? page : 1;
}

function parseSessionLimit(value: string | null): number {
    const parsed = Number.parseInt(value ?? "", 10);
    return Number.isFinite(parsed) ? Math.min(50, Math.max(1, parsed)) : 10;
}

function NotebookStudyContent() {
    const { notebook } = useNotebookWorkspace();
    const { t } = useLanguage();
    const { timeZone } = useTimeZone();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();

    const mode: StudyMode = searchParams.get("mode") === "practice" ? "practice" : "review";
    const page = parsePage(searchParams.get("page"));
    const urlSession = searchParams.get("session") === "1";
    const urlLimit = searchParams.get("limit");
    const urlItemId = searchParams.get("itemId");

    const [dueData, setDueData] = useState<PaginatedResponse<DueReviewItem> | null>(null);
    const [loadError, setLoadError] = useState(false);
    const [sessionActive, setSessionActive] = useState(urlSession);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [limitInput, setLimitInput] = useState(urlLimit ? String(parseSessionLimit(urlLimit)) : "10");
    const [sessionLimit, setSessionLimit] = useState(parseSessionLimit(urlLimit));
    const [sessionInitialItemId, setSessionInitialItemId] = useState<string | null>(urlItemId);

    const fetchDue = useCallback(async (targetPage: number) => {
        setLoadError(false);
        try {
            const params = new URLSearchParams({
                subjectId: notebook.id,
                page: String(targetPage),
                pageSize: String(DEFAULT_PAGE_SIZE),
            });
            const result = await apiClient.get<PaginatedResponse<DueReviewItem>>(`/api/review/due?${params.toString()}`);
            setDueData(result);
        } catch (error) {
            setLoadError(true);
            frontendLogger.error("[NotebookStudy]", "Failed to fetch due reviews", { error, subjectId: notebook.id });
        }
    }, [notebook.id, setDueData, setLoadError]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 进入或翻页时加载当前错题本的到期复习题
        void fetchDue(page);
    }, [page, fetchDue]);

    const switchMode = (nextMode: StudyMode) => {
        setSessionActive(false);
        const params = new URLSearchParams();
        if (nextMode === "practice") params.set("mode", "practice");
        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    };

    const changePage = (targetPage: number) => {
        const params = new URLSearchParams(searchParams.toString());
        if (targetPage === 1) params.delete("page");
        else params.set("page", String(targetPage));
        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    };

    const startSession = () => {
        const count = parseSessionLimit(limitInput);
        setSessionLimit(count);
        setSessionInitialItemId(null);
        setPickerOpen(false);
        setSessionActive(true);
        const params = new URLSearchParams(searchParams.toString());
        params.delete("mode");
        params.set("session", "1");
        params.set("limit", String(count));
        params.delete("itemId");
        router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    };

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

    const todayStart = getDayRange(new Date(), timeZone).start;
    const dueLabel = (item: DueReviewItem) => {
        const date = formatDateTime(item.nextReviewAt, "MM/dd", timeZone);
        return new Date(item.nextReviewAt) < todayStart
            ? t.review.overdue.replace("{date}", date)
            : t.review.dueOn.replace("{date}", date);
    };

    const hasDue = !!dueData && dueData.total > 0;

    return (
        <div className="space-y-6">
            {/* 顶部二选一模式卡片：明确区分「重做到期原题」与「AI 生成变式新题」 */}
            <div className="grid gap-3 sm:grid-cols-2">
                <button
                    type="button"
                    onClick={() => switchMode("review")}
                    aria-pressed={mode === "review"}
                    className={cn(
                        "flex items-start gap-3 rounded-2xl border p-4 text-left transition-all",
                        mode === "review"
                            ? "border-primary bg-primary/5 shadow-sm"
                            : "bg-card hover:border-primary/40 hover:bg-accent/30",
                    )}
                >
                    <span className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                        mode === "review" ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary",
                    )}>
                        <CalendarCheck className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1 space-y-1">
                        <span className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-foreground">{t.notebooks.study.reviewTitle}</span>
                            {dueData && (
                                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                                    {t.review.dueCount.replace("{count}", String(dueData.total))}
                                </span>
                            )}
                        </span>
                        <span className="block text-xs text-muted-foreground">{t.notebooks.study.reviewDesc}</span>
                    </span>
                </button>

                <button
                    type="button"
                    onClick={() => switchMode("practice")}
                    aria-pressed={mode === "practice"}
                    className={cn(
                        "flex items-start gap-3 rounded-2xl border p-4 text-left transition-all",
                        mode === "practice"
                            ? "border-primary bg-primary/5 shadow-sm"
                            : "bg-card hover:border-primary/40 hover:bg-accent/30",
                    )}
                >
                    <span className={cn(
                        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                        mode === "practice" ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary",
                    )}>
                        <Sparkles className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1 space-y-1">
                        <span className="block font-semibold text-foreground">{t.notebooks.study.practiceTitle}</span>
                        <span className="block text-xs text-muted-foreground">{t.notebooks.study.practiceDesc}</span>
                    </span>
                </button>
            </div>

            {mode === "review" ? (
                <div className="space-y-4">
                    {hasDue && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3">
                            <p className="text-sm text-muted-foreground">{t.review.desc}</p>
                            <div className="flex flex-wrap items-center gap-2">
                                {sessionActive ? (
                                    <Button variant="outline" size="sm" onClick={closeSession}>
                                        <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                                        {t.review.sessionBack}
                                    </Button>
                                ) : (
                                    <>
                                        <Button variant="outline" size="sm" asChild>
                                            <Link href={`/notebooks/${notebook.id}/exams`}>
                                                <Printer className="mr-1.5 h-3.5 w-3.5" />
                                                {t.notebooks.study.goToExamsForPrint}
                                            </Link>
                                        </Button>
                                        <Button size="sm" onClick={() => setPickerOpen(true)}>
                                            <ListOrdered className="mr-1.5 h-3.5 w-3.5" />
                                            {t.review.sessionStart}
                                        </Button>
                                    </>
                                )}
                            </div>
                        </div>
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
                        <ReviewSession
                            subjectId={notebook.id}
                            onClose={closeSession}
                            limit={sessionLimit}
                            initialItemId={sessionInitialItemId}
                        />
                    ) : (
                        <>
                            {!dueData && loadError && (
                                <LoadErrorState
                                    title={t.review.loadErrorTitle}
                                    description={t.review.loadErrorDesc}
                                    retryLabel={t.review.loadErrorRetry}
                                    onRetry={() => void fetchDue(page)}
                                />
                            )}

                            {!dueData && !loadError && (
                                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                                    {Array.from({ length: 6 }, (_, i) => (
                                        <div key={i} className="h-52 animate-pulse rounded-2xl bg-muted" />
                                    ))}
                                </div>
                            )}

                            {dueData && dueData.total === 0 && (
                                <EmptyState
                                    icon={CalendarCheck}
                                    title={t.review.empty}
                                    description={t.review.emptyHint}
                                />
                            )}

                            {dueData && dueData.items.length > 0 && (
                                <>
                                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                                        {dueData.items.map((item) => (
                                            <div key={item.id} className="flex flex-col gap-2">
                                                <div className="flex-1">
                                                    <ErrorItemCard
                                                        item={item}
                                                        selectMode={false}
                                                        selected={false}
                                                        onToggleSelect={() => {}}
                                                        selectedTag={null}
                                                        onTagClick={(tag) => router.push(`/notebooks/${notebook.id}?tag=${encodeURIComponent(tag)}`)}
                                                    />
                                                </div>
                                                <div className="flex items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
                                                    <span>
                                                        {dueLabel(item)} · {t.review.round
                                                            .replace("{round}", String(item.reviewStage + 1))
                                                            .replace("{total}", String(REVIEW_INTERVALS.length))}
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
                                    <Pagination
                                        page={page}
                                        totalPages={dueData.totalPages}
                                        total={dueData.total}
                                        pageSize={dueData.pageSize}
                                        onPageChange={changePage}
                                    />
                                </>
                            )}
                        </>
                    )}
                </div>
            ) : (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-sm text-muted-foreground">
                        <span>{t.notebooks.study.practiceFromMistakesHint}</span>
                        <Button variant="outline" size="sm" asChild>
                            <Link href={`/notebooks/${notebook.id}`}>{t.notebooks.tabs.list}</Link>
                        </Button>
                    </div>
                    <PracticeHistory fixedNotebookId={notebook.id} />
                </div>
            )}
        </div>
    );
}

export default function NotebookStudyPage() {
    return (
        <Suspense fallback={<div className="h-40 animate-pulse rounded-2xl bg-muted" />}>
            <NotebookStudyContent />
        </Suspense>
    );
}
