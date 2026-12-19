"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ScanText } from "lucide-react";
import { ImportBatchCard } from "@/components/import-batch/import-batch-card";
import { ImportTaskCard } from "@/components/import-tasks/import-task-card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PageLoading } from "@/components/ui/page-loading";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";
import { IMPORT_TASK_FILTERS, filterImportCenter } from "@/lib/import/import-task-filter";
import type { ImportTaskFilter } from "@/lib/import/import-task-filter";
import { useImportTaskActions } from "@/lib/hooks/use-import-task-actions";
import { useImportTaskList } from "@/lib/hooks/use-import-tasks";
import { frontendLogger } from "@/lib/frontend-logger";
import { markImportBatchRead } from "@/lib/import/import-batch-client";
import { markImportTaskRead } from "@/lib/import/import-task-client";
import { useSimpleListReturnPosition } from "@/lib/hooks/use-list-return-position";
import { useNow } from "@/lib/hooks/use-now";
import { writeReviewQueue } from "@/lib/navigation/review-queue";
import type { ImportTaskSummary } from "@/lib/import/import-task-types";
import { cn } from "@/lib/utils";

/** 识别任务列表：执行中、待校对、失败与最近保存的任务；多题批次作为一批显示，不拆成零散任务 */
export default function ImportTasksPage() {
    const { t } = useLanguage();
    usePageTitle(t.importTasks.title);
    const { data, refresh } = useImportTaskList();
    const actions = useImportTaskActions(refresh);
    const now = useNow((data?.activeCount ?? 0) > 0);
    const [filter, setFilter] = useState<ImportTaskFilter>("all");
    const markedReadRef = useRef<Set<string>>(new Set());

    // 打开列表页即视为已查看已保存的任务与全部完成的批次（待校对/失败/待确认仍保留未读提示）
    useEffect(() => {
        if (!data) return;
        for (const task of data.tasks) {
            if (task.status !== "saved" || !task.unread) continue;
            const key = `task:${task.id}`;
            if (markedReadRef.current.has(key)) continue;
            markedReadRef.current.add(key);
            markImportTaskRead(task.id).catch((error: unknown) => {
                markedReadRef.current.delete(key);
                frontendLogger.warn("[ImportTasks]", "Mark saved task read failed", { error });
            });
        }
        for (const batch of data.batches ?? []) {
            if (batch.phase !== "done" || !batch.unread) continue;
            const key = `batch:${batch.id}`;
            if (markedReadRef.current.has(key)) continue;
            markedReadRef.current.add(key);
            markImportBatchRead(batch.id).catch((error: unknown) => {
                markedReadRef.current.delete(key);
                frontendLogger.warn("[ImportTasks]", "Mark done batch read failed", { error });
            });
        }
    }, [data]);
    const restoreFilter = useCallback((savedFilter: string) => {
        if ((IMPORT_TASK_FILTERS as readonly string[]).includes(savedFilter)) {
            setFilter(savedFilter as ImportTaskFilter);
        }
    }, []);
    const { storageKey, highlightedId, recordNavigation, recordFilter } = useSimpleListReturnPosition(
        "import-tasks",
        Boolean(data),
        { filter, onRestoreFilter: restoreFilter },
    );
    const view = useMemo(() => data ? filterImportCenter(data, filter) : null, [data, filter]);
    const sortedEntries = useMemo(() => [
        ...(view?.batches ?? []).map((batch) => ({ kind: "batch" as const, createdAt: batch.createdAt, batch })),
        ...(view?.tasks ?? []).map((task) => ({ kind: "task" as const, createdAt: task.createdAt, task })),
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [view]);
    const reviewTaskIds = useMemo(
        () => (view?.tasks ?? []).filter((task) => task.status === "review").map((task) => task.id),
        [view],
    );
    const savedItemIds = useMemo(
        () => (view?.tasks ?? [])
            .filter((task): task is ImportTaskSummary & { errorItemId: string } => task.status === "saved" && Boolean(task.errorItemId))
            .map((task) => task.errorItemId),
        [view],
    );

    const handleFilterChange = (value: ImportTaskFilter) => {
        setFilter(value);
        recordFilter(value);
    };

    const handleReviewTask = (task: ImportTaskSummary) => {
        recordNavigation(task.id);
        if (typeof window !== "undefined") {
            writeReviewQueue(window.sessionStorage, {
                kind: "import-task",
                returnHref: "/import-tasks",
                positionKey: storageKey,
                ids: reviewTaskIds,
            });
        }
        actions.openReview(task);
    };

    const handleViewTaskItem = (task: ImportTaskSummary) => {
        const anchorId = task.errorItemId ?? task.id;
        recordNavigation(anchorId);
        if (typeof window !== "undefined" && task.errorItemId) {
            writeReviewQueue(window.sessionStorage, {
                kind: "error-item",
                returnHref: "/import-tasks",
                positionKey: storageKey,
                ids: savedItemIds,
            });
        }
        actions.viewItem(task);
    };

    return (
        <main className="mx-auto max-w-3xl space-y-4 px-4 py-6 md:px-8 md:py-8">
            <PageHeader backHref="/" title={t.importTasks.title} description={t.importTasks.description} />
            {!data ? (
                <PageLoading />
            ) : data.tasks.length === 0 && !data.batches?.length ? (
                <EmptyState
                    icon={ScanText}
                    title={t.importTasks.empty}
                    action={<Link href="/"><Button>{t.importTasks.backHome}</Button></Link>}
                />
            ) : (
                <>
                    <div role="group" aria-label={t.importTasks.filter.label} className="flex flex-wrap gap-2">
                        {IMPORT_TASK_FILTERS.map((value) => (
                            <button
                                key={value}
                                type="button"
                                aria-pressed={filter === value}
                                onClick={() => handleFilterChange(value)}
                                className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                                    filter === value
                                        ? "border-primary bg-primary text-primary-foreground"
                                        : "border-border bg-background hover:bg-muted"
                                }`}
                            >
                                {t.importTasks.filter[value]}
                                <span className="ml-1.5 tabular-nums opacity-80">{view?.counts[value] ?? 0}</span>
                            </button>
                        ))}
                    </div>
                    {view && view.tasks.length === 0 && view.batches.length === 0 ? (
                        <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                            {t.importTasks.filter.empty}
                        </p>
                    ) : (
                        <ul className="space-y-3">
                            {sortedEntries.map((entry) => entry.kind === "batch" ? (
                                <li
                                    key={`batch-${entry.batch.id}`}
                                    data-return-item-id={`batch-${entry.batch.id}`}
                                    className={cn(
                                        "rounded-lg transition-shadow duration-300",
                                        highlightedId === `batch-${entry.batch.id}` && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                                    )}
                                >
                                    <ImportBatchCard
                                        batch={entry.batch}
                                        onOpen={() => recordNavigation(`batch-${entry.batch.id}`)}
                                    />
                                </li>
                            ) : (
                                <li
                                    key={entry.task.id}
                                    data-return-item-id={entry.task.errorItemId ?? entry.task.id}
                                    className={cn(
                                        "rounded-lg transition-shadow duration-300",
                                        (highlightedId === entry.task.id || (entry.task.errorItemId && highlightedId === entry.task.errorItemId))
                                            && "ring-2 ring-primary ring-offset-2 ring-offset-background",
                                    )}
                                >
                                    <ImportTaskCard
                                        task={entry.task}
                                        now={now}
                                        onReview={() => handleReviewTask(entry.task)}
                                        onViewItem={() => handleViewTaskItem(entry.task)}
                                        onRetry={() => actions.retry(entry.task)}
                                        onDiscard={() => actions.discard(entry.task)}
                                    />
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}
            <p className="text-xs text-muted-foreground">{t.importTasks.retentionHint}</p>
        </main>
    );
}
