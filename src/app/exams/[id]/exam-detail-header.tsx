"use client";

import Link from "next/link";
import { Check, ClipboardCheck, ImagePlus, Loader2, Pencil, Printer, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BackButton } from "@/components/ui/back-button";
import { ExamStatusBadge } from "@/components/exam/exam-status-badge";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { formatDateTime } from "@/lib/date-time";
import { formatExamScore, summarizeExamScores } from "@/lib/exam/exam-score";
import { buildExamDetailHref, buildExamPrintHref } from "@/lib/exam/exam-navigation";
import { summarizePaperModes } from "@/lib/exam/exam-types";
import type { ExamPaperDetail } from "@/types/api";

interface ExamDetailHeaderProps {
    paper: ExamPaperDetail;
    backUrl: string;
    returnTo: string | null;
    readyCount: number;
    gradedCount: number;
    gradeableCount: number;
    recordableCount: number;
    hasFailed: boolean;
    isRecording: boolean;
    editingTitle: boolean;
    titleDraft: string;
    savingTitle: boolean;
    gradingAll: boolean;
    retrying: boolean;
    retryRunning: boolean;
    deleting: boolean;
    onTitleDraftChange: (value: string) => void;
    onStartEditTitle: () => void;
    onCancelEditTitle: () => void;
    onSaveTitle: () => void;
    onOpenAnswerUpload: () => void;
    onGradeAll: () => void;
    onStartRecording: () => void;
    onRetryFailed: () => void;
    onDeletePaper: () => void;
}

/**
 * 试卷详情页头部与操作工具栏（纯展示子组件）。
 */
export function ExamDetailHeader({
    paper,
    backUrl,
    returnTo,
    readyCount,
    gradedCount,
    gradeableCount,
    recordableCount,
    hasFailed,
    isRecording,
    editingTitle,
    titleDraft,
    savingTitle,
    gradingAll,
    retrying,
    retryRunning,
    deleting,
    onTitleDraftChange,
    onStartEditTitle,
    onCancelEditTitle,
    onSaveTitle,
    onOpenAnswerUpload,
    onGradeAll,
    onStartRecording,
    onRetryFailed,
    onDeletePaper,
}: ExamDetailHeaderProps) {
    const { t } = useLanguage();
    const { timeZone } = useTimeZone();
    const readyScoreSummary = summarizeExamScores(
        paper.questions.filter((q) => q.status === "ready").map((q) => q.score ?? null),
    );
    const modeSummary = summarizePaperModes(paper.questions, paper.mode);

    return (
        <>
            <div className="flex items-start gap-3">
                <BackButton fallbackUrl={backUrl} className="-ml-2 shrink-0" />
                <div className="flex-1 min-w-0 space-y-2">
                    {editingTitle ? (
                        <form
                            className="flex items-center gap-1.5"
                            onSubmit={(event) => {
                                event.preventDefault();
                                onSaveTitle();
                            }}
                        >
                            <Input
                                value={titleDraft}
                                onChange={(event) => onTitleDraftChange(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === "Escape") {
                                        event.preventDefault();
                                        onCancelEditTitle();
                                    }
                                }}
                                placeholder={t.exam.titlePlaceholder}
                                maxLength={100}
                                disabled={savingTitle}
                                autoFocus
                                className="h-9 max-w-xl text-base font-semibold"
                                data-testid="exam-title-input"
                            />
                            <Button type="submit" size="icon" variant="ghost" disabled={savingTitle} aria-label={t.common.save} data-testid="exam-save-title">
                                {savingTitle ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                            </Button>
                            <Button type="button" size="icon" variant="ghost" disabled={savingTitle} onClick={onCancelEditTitle} aria-label={t.common.cancel} data-testid="exam-cancel-title">
                                <X className="h-4 w-4" />
                            </Button>
                        </form>
                    ) : (
                        <div className="flex items-center gap-1.5">
                            <h1 className="text-xl sm:text-2xl font-bold tracking-tight break-words">{paper.title}</h1>
                            <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={onStartEditTitle}
                                className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                                aria-label={t.exam.editTitle}
                                title={t.exam.editTitle}
                                data-testid="exam-edit-title"
                            >
                                <Pencil className="h-4 w-4" />
                            </Button>
                        </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                        <ExamStatusBadge status={paper.status} gradedCount={gradedCount} totalCount={readyCount} />
                        {modeSummary.isMixed ? (
                            <Badge variant="secondary">
                                {t.exam.modeMixedSummary
                                    .replace("{original}", String(modeSummary.originalCount))
                                    .replace("{generate}", String(modeSummary.generateCount))}
                            </Badge>
                        ) : modeSummary.originalCount > 0 ? (
                            <Badge variant="secondary">{t.exam.modes.original}</Badge>
                        ) : null}
                        <span>{t.exam.progress.replace("{ready}", String(readyCount)).replace("{total}", String(paper.questions.length))}</span>
                        {readyCount > 0 && (
                            <span>{t.exam.gradedProgress.replace("{graded}", String(gradedCount)).replace("{total}", String(readyCount))}</span>
                        )}
                        {readyScoreSummary.total !== null && (
                            <span>
                                {t.exam.totalScore.replace("{total}", formatExamScore(readyScoreSummary.total))}
                                {readyScoreSummary.unscored > 0 && (
                                    <span className="text-xs">{t.exam.parenthesizedUnscored.replace("{count}", String(readyScoreSummary.unscored))}</span>
                                )}
                            </span>
                        )}
                        <span>{formatDateTime(paper.createdAt, "yyyy-MM-dd HH:mm", timeZone)}</span>
                    </div>
                </div>
            </div>

            <div className="flex flex-wrap gap-2">
                {readyCount === 0 ? (
                    <Button variant="outline" size="sm" disabled>
                        <Printer className="mr-2 h-4 w-4" />
                        {t.exam.print}
                    </Button>
                ) : (
                    <Link href={buildExamPrintHref(paper.id, returnTo ? buildExamDetailHref(paper.id, returnTo) : undefined)}>
                        <Button variant="outline" size="sm">
                            <Printer className="mr-2 h-4 w-4" />
                            {t.exam.print}
                        </Button>
                    </Link>
                )}
                {readyCount > 0 && (
                    <Button variant="outline" size="sm" onClick={onOpenAnswerUpload}>
                        <ImagePlus className="mr-2 h-4 w-4" />
                        {t.exam.answerUpload.entry}
                    </Button>
                )}
                {gradeableCount > 0 && !isRecording && (
                    <Button variant="outline" size="sm" onClick={onGradeAll} disabled={gradingAll}>
                        {gradingAll ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                        {gradingAll ? t.exam.aiGrading : t.exam.aiGradeAll}
                    </Button>
                )}
                {!isRecording && recordableCount > 0 && (
                    <Button size="sm" onClick={onStartRecording} className="lg:hidden">
                        <ClipboardCheck className="mr-2 h-4 w-4" />
                        {t.exam.recordResults}
                    </Button>
                )}
                {hasFailed && paper.status !== "generating" && (
                    <Button variant="outline" size="sm" onClick={onRetryFailed} disabled={retryRunning || retrying}>
                        {retryRunning || retrying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />}
                        {retryRunning || retrying ? t.exam.questionPending : t.exam.retryFailed}
                    </Button>
                )}
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={onDeletePaper}
                    disabled={deleting}
                    className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 sm:ml-auto"
                >
                    {deleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                    {t.exam.delete}
                </Button>
            </div>
        </>
    );
}
