"use client";

import { useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import {
    findAdjacentQuestionId,
    findNextPendingQuestionId,
    summarizeAnswerSheet,
} from "@/lib/exam/exam-answer-sheet";
import type { AnswerSheetEntry, AnswerSheetItemStatus, AnswerSheetSection } from "@/lib/exam/exam-answer-sheet";
import { cn } from "@/lib/utils";

interface ExamAnswerSheetProps {
    sections: AnswerSheetSection[];
    activeQuestionId: string | null;
    /** 是否处于录入批改结果模式 */
    isEditing: boolean;
    onJump: (questionId: string) => void;
}

const STATUS_BUTTON_CLASSES: Record<AnswerSheetItemStatus, string> = {
    correct: "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60",
    wrong: "border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200 dark:hover:bg-rose-900/60",
    pending: "border-amber-300 bg-amber-50/70 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-900/50",
    not_attempted: "border-dashed border-slate-400 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-slate-600 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-700",
    unavailable: "border-muted bg-muted/60 text-muted-foreground line-through opacity-70 hover:bg-muted",
};

const STATUS_DOT_CLASSES: Record<AnswerSheetItemStatus, string> = {
    correct: "bg-emerald-500",
    wrong: "bg-rose-500",
    pending: "bg-amber-400",
    not_attempted: "bg-slate-400",
    unavailable: "bg-muted-foreground/40",
};

const STATUS_ORDER: readonly AnswerSheetItemStatus[] = [
    "correct",
    "wrong",
    "pending",
    "not_attempted",
    "unavailable",
];

/** 试卷答题卡式题号导航：按大题分组展示各题批改状态，支持跳转、上一题/下一题与下一个未批。 */
export function ExamAnswerSheet({
    sections,
    activeQuestionId,
    isEditing,
    onJump,
}: ExamAnswerSheetProps) {
    const { t } = useLanguage();
    const labels = t.exam.answerSheet;
    const [mobileOpen, setMobileOpen] = useState(isEditing);
    const [prevEditing, setPrevEditing] = useState(isEditing);

    if (prevEditing !== isEditing) {
        setPrevEditing(isEditing);
        if (isEditing) setMobileOpen(true);
    }

    const allEntries: AnswerSheetEntry[] = sections.flatMap((section) => section.items);
    if (allEntries.length === 0) return null;

    const summary = summarizeAnswerSheet(allEntries);
    const prevId = findAdjacentQuestionId(allEntries, activeQuestionId, "prev");
    const nextId = findAdjacentQuestionId(allEntries, activeQuestionId, "next");
    const nextPendingId = findNextPendingQuestionId(allEntries, activeQuestionId);

    const statusLabel: Record<AnswerSheetItemStatus, string> = {
        correct: labels.correct,
        wrong: labels.wrong,
        pending: labels.pending,
        not_attempted: labels.notAttempted,
        unavailable: labels.unavailable,
    };

    const statusCount: Record<AnswerSheetItemStatus, number> = {
        correct: summary.correct,
        wrong: summary.wrong,
        pending: summary.pending,
        not_attempted: summary.notAttempted,
        unavailable: summary.unavailable,
    };

    const renderBody = () => (
        <div className="space-y-3">
            <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
                {STATUS_ORDER.map((status) => (
                    <span key={status} className="inline-flex items-center gap-1">
                        <span className={cn("h-2 w-2 rounded-full", STATUS_DOT_CLASSES[status])} aria-hidden="true" />
                        <span>{statusLabel[status]}</span>
                        <span className="tabular-nums font-medium text-foreground">{statusCount[status]}</span>
                    </span>
                ))}
            </div>

            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-0.5 lg:max-h-[50vh]">
                {sections.map((section) => (
                    <div key={section.title || "default"} className="space-y-1.5">
                        {section.title && (
                            <p className="text-xs font-medium text-muted-foreground truncate" title={section.title}>
                                {section.title}
                            </p>
                        )}
                        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8 lg:grid-cols-5">
                            {section.items.map((item) => {
                                const isActive = activeQuestionId === item.id;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => onJump(item.id)}
                                        aria-current={isActive ? "true" : undefined}
                                        aria-label={labels.jumpTo
                                            .replace("{num}", String(item.displayNumber))
                                            .replace("{status}", statusLabel[item.status])}
                                        title={`${item.displayNumber}. ${statusLabel[item.status]}`}
                                        data-testid={`exam-sheet-q-${item.displayNumber}`}
                                        data-status={item.status}
                                        className={cn(
                                            "h-8 rounded border text-xs font-medium tabular-nums transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                            STATUS_BUTTON_CLASSES[item.status],
                                            isActive && "ring-2 ring-primary ring-offset-1",
                                        )}
                                    >
                                        {item.displayNumber}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!prevId}
                    onClick={() => prevId && onJump(prevId)}
                    className="h-8 px-2 text-xs"
                >
                    <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                    {labels.prev}
                </Button>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!nextId}
                    onClick={() => nextId && onJump(nextId)}
                    className="h-8 px-2 text-xs"
                >
                    {labels.next}
                    <ChevronRight className="ml-1 h-3.5 w-3.5" />
                </Button>
                <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={!nextPendingId}
                    onClick={() => nextPendingId && onJump(nextPendingId)}
                    data-testid="exam-sheet-next-pending"
                    className="col-span-2 h-8 px-2 text-xs"
                >
                    <SkipForward className="mr-1 h-3.5 w-3.5" />
                    {labels.nextPending}
                    {summary.pending > 0 ? ` (${summary.pending})` : ""}
                </Button>
            </div>
        </div>
    );

    return (
        <nav
            aria-label={labels.title}
            data-testid="exam-answer-sheet"
            className="rounded-lg border bg-card p-3 shadow-sm lg:sticky lg:top-20"
        >
            <div className="flex items-center justify-between gap-2 lg:mb-2">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold truncate">{labels.title}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                        {summary.recordable - summary.pending}/{summary.recordable}
                    </span>
                </div>
                <button
                    type="button"
                    onClick={() => setMobileOpen((prev) => !prev)}
                    aria-expanded={mobileOpen}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
                >
                    {mobileOpen ? labels.collapse : labels.expand}
                    {mobileOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
            </div>
            <div className="hidden lg:block">{renderBody()}</div>
            {mobileOpen && <div className="mt-2.5 lg:hidden">{renderBody()}</div>}
        </nav>
    );
}
