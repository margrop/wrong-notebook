"use client";

import { useState } from "react";
import {
    CheckCircle2,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    ClipboardCheck,
    Loader2,
    Save,
    SkipForward,
} from "lucide-react";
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
    /** 是否存在可录入结果的题目 */
    canRecord?: boolean;
    /** 是否正在保存结果 */
    isSaving?: boolean;
    /** 当前已选择结果的题数 */
    selectedCount?: number;
    /** 是否满足保存条件（非保存中、已填日期且至少选了一题） */
    canSave?: boolean;
    onStartRecording?: () => void;
    onSaveResults?: () => void;
    onCancelRecording?: () => void;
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

/** 试卷答题卡式题号导航：按大题分组展示各题批改状态，支持折叠、快捷跳转与右侧固定录入结果入口。 */
export function ExamAnswerSheet({
    sections,
    activeQuestionId,
    isEditing,
    onJump,
    canRecord = false,
    isSaving = false,
    selectedCount = 0,
    canSave = false,
    onStartRecording,
    onSaveResults,
    onCancelRecording,
}: ExamAnswerSheetProps) {
    const { t } = useLanguage();
    const labels = t.exam.answerSheet;
    const [desktopOpen, setDesktopOpen] = useState(true);
    const [mobileOpen, setMobileOpen] = useState(isEditing);
    const [prevEditing, setPrevEditing] = useState(isEditing);

    if (prevEditing !== isEditing) {
        setPrevEditing(isEditing);
        if (isEditing) {
            setMobileOpen(true);
            setDesktopOpen(true);
        }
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

    const showDesktopRecordAction = !isEditing && canRecord && Boolean(onStartRecording);
    const showDesktopSaveActions = isEditing && Boolean(onSaveResults) && Boolean(onCancelRecording);

    return (
        <nav
            aria-label={labels.title}
            data-testid="exam-answer-sheet"
            className="rounded-lg border bg-card p-3 shadow-sm"
        >
            <div className="flex items-center justify-between gap-2">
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
                    data-testid="exam-sheet-toggle-mobile"
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
                >
                    {mobileOpen ? labels.collapse : labels.expand}
                    {mobileOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                <button
                    type="button"
                    onClick={() => setDesktopOpen((prev) => !prev)}
                    aria-expanded={desktopOpen}
                    data-testid="exam-sheet-toggle-desktop"
                    className="hidden items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground lg:inline-flex"
                >
                    {desktopOpen ? labels.collapse : labels.expand}
                    {desktopOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
            </div>

            {summary.recordable > 0 && (
                <div
                    data-testid="exam-sheet-pending-status"
                    className={cn(
                        "mt-2 flex items-center gap-1.5 rounded-md px-2 py-1 text-xs",
                        summary.pending > 0
                            ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                            : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200",
                    )}
                >
                    {summary.pending > 0 ? (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                    ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    )}
                    <span className="truncate">
                        {summary.pending > 0
                            ? labels.pendingReminder.replace("{count}", String(summary.pending))
                            : labels.allRecorded}
                    </span>
                </div>
            )}

            <div className={cn("mt-2.5 space-y-3", mobileOpen ? "block" : "hidden", desktopOpen ? "lg:block" : "lg:hidden")}>
                <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
                    {STATUS_ORDER.map((status) => (
                        <span key={status} className="inline-flex items-center gap-1">
                            <span className={cn("h-2 w-2 rounded-full", STATUS_DOT_CLASSES[status])} aria-hidden="true" />
                            <span>{statusLabel[status]}</span>
                            <span className="tabular-nums font-medium text-foreground">{statusCount[status]}</span>
                        </span>
                    ))}
                </div>

                <div className="space-y-2.5 max-h-60 overflow-y-auto pr-0.5 lg:max-h-[42vh]">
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

            {(showDesktopRecordAction || showDesktopSaveActions) && (
                <div className="mt-2.5 hidden flex-col gap-1.5 border-t pt-2.5 lg:flex">
                    {showDesktopRecordAction && (
                        <Button
                            type="button"
                            size="sm"
                            onClick={onStartRecording}
                            data-testid="exam-sheet-record-results"
                            className="w-full"
                        >
                            <ClipboardCheck className="mr-1.5 h-4 w-4" />
                            {t.exam.recordResults}
                        </Button>
                    )}
                    {showDesktopSaveActions && (
                        <>
                            {selectedCount === 0 && (
                                <p className="text-[11px] text-muted-foreground">{t.exam.noResultSelected}</p>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                onClick={onSaveResults}
                                disabled={!canSave}
                                data-testid="exam-sheet-save-results"
                                className="w-full"
                            >
                                {isSaving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
                                {t.exam.saveResults}
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={onCancelRecording}
                                disabled={isSaving}
                                data-testid="exam-sheet-cancel-results"
                                className="w-full"
                            >
                                {t.exam.cancel}
                            </Button>
                        </>
                    )}
                </div>
            )}
        </nav>
    );
}
