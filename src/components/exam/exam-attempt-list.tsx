"use client";

import { useState } from "react";
import { Pencil, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PracticeResultPicker } from "@/components/practice-result-picker";
import { RESULT_BADGE_CLASS } from "@/components/mastery-panel";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { formatDateTime } from "@/lib/date-time";
import { toast } from "@/lib/feedback";
import { getApiErrorMessage } from "@/lib/error-message";
import type { ExamQuestionAttempt, PracticeResult } from "@/types/api";

/** 人工修正提交的字段；只提交实际改动 */
export interface ExamAttemptPatch {
    result?: PracticeResult;
    score?: number | null;
    comment?: string | null;
}

interface ExamAttemptListProps {
    attempts: ExamQuestionAttempt[];
    previewComment?: string;
    /** 删除一次作答记录（撤销判定） */
    onDelete: (attemptId: string) => void;
    /** 人工改判：更新整题结果、得分或评语 */
    onUpdate: (attemptId: string, patch: ExamAttemptPatch) => Promise<void>;
}

/** 试卷题目上的历次作答记录：结果徽标、删除/改判入口与最近一次评语 */
export function ExamAttemptList({ attempts, previewComment, onDelete, onUpdate }: ExamAttemptListProps) {
    const { t } = useLanguage();
    const { timeZone } = useTimeZone();
    const [editing, setEditing] = useState<ExamQuestionAttempt | null>(null);
    const latestComment = previewComment ?? attempts[attempts.length - 1]?.mistakeAnalysis;

    return (
        <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
                {attempts.map((attempt, index) => (
                    <Badge key={attempt.id} variant="outline" className={`gap-1 font-normal ${RESULT_BADGE_CLASS[attempt.result] || ""}`}>
                        <span>{t.exam.attemptLabel.replace("{n}", String(index + 1))}</span>
                        <span className="tabular-nums">{formatDateTime(attempt.createdAt, "MM-dd", timeZone)}</span>
                        <span className="font-semibold">{t.mastery.results[attempt.result]}</span>
                        {attempt.score !== null && attempt.score !== undefined && (
                            <span className="tabular-nums">
                                · {Number.isInteger(attempt.score) ? attempt.score : attempt.score.toFixed(1)} {t.exam.scoreUnit}
                            </span>
                        )}
                        <button
                            type="button"
                            aria-label={t.exam.editAttempt}
                            title={t.exam.editAttempt}
                            className="flex h-7 w-7 items-center justify-center rounded hover:bg-black/10"
                            onClick={() => setEditing(attempt)}
                        >
                            <Pencil className="h-4 w-4" />
                        </button>
                        <button
                            type="button"
                            aria-label={t.mastery.deleteRecord}
                            title={t.mastery.deleteRecord}
                            className="flex h-7 w-7 items-center justify-center rounded hover:bg-black/10"
                            onClick={() => onDelete(attempt.id)}
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </Badge>
                ))}
            </div>
            {latestComment && (
                <div className="rounded-md bg-muted/40 p-2 text-xs">
                    <span className="font-medium">{t.exam.attemptComment}</span>
                    <MarkdownRenderer content={latestComment} className="mt-1" />
                </div>
            )}
            <ExamAttemptEditDialog
                key={editing?.id ?? "closed"}
                attempt={editing}
                onClose={() => setEditing(null)}
                onUpdate={onUpdate}
            />
        </>
    );
}

interface ExamAttemptEditDialogProps {
    attempt: ExamQuestionAttempt | null;
    onClose: () => void;
    onUpdate: (attemptId: string, patch: ExamAttemptPatch) => Promise<void>;
}

/** 人工修正 AI 判定的对话框：改结果、得分与评语，保存后刷新试卷详情 */
function ExamAttemptEditDialog({ attempt, onClose, onUpdate }: ExamAttemptEditDialogProps) {
    const { t } = useLanguage();
    const [result, setResult] = useState<PracticeResult>(attempt?.result ?? "wrong");
    const [score, setScore] = useState(attempt?.score === null || attempt?.score === undefined ? "" : String(attempt.score));
    const [comment, setComment] = useState(attempt?.mistakeAnalysis ?? "");
    const [saving, setSaving] = useState(false);

    const save = async () => {
        if (!attempt) return;
        setSaving(true);
        try {
            const parsedScore = score.trim() === "" ? null : Number(score);
            await onUpdate(attempt.id, {
                result,
                score: parsedScore,
                comment: comment.trim() || null,
            });
            toast.success(t.exam.correctionSaved);
            onClose();
        } catch (error) {
            toast.error(getApiErrorMessage(error) || t.exam.correctionFailed);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={!!attempt} onOpenChange={(open) => { if (!open) onClose(); }}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t.exam.editAttempt}</DialogTitle>
                </DialogHeader>
                <p className="text-sm text-muted-foreground">{t.exam.editAttemptHint}</p>
                <div className="space-y-3">
                    <PracticeResultPicker value={result} onChange={setResult} disabled={saving} size="sm" />
                    <label className="flex items-center gap-2 text-sm">
                        {t.exam.attemptScore}
                        <Input
                            type="number" inputMode="decimal"
                            min={0}
                            max={1000}
                            step={0.1}
                            value={score}
                            onChange={(event) => setScore(event.target.value)}
                            placeholder={t.exam.questionScorePlaceholder}
                            disabled={saving}
                            className="h-8 w-28 text-sm"
                        />
                    </label>
                    <Textarea
                        value={comment}
                        onChange={(event) => setComment(event.target.value)}
                        placeholder={t.exam.attemptCommentPlaceholder}
                        rows={3}
                        disabled={saving}
                        className="text-sm"
                    />
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={onClose} disabled={saving}>{t.exam.cancel}</Button>
                    <Button onClick={() => void save()} disabled={saving}>
                        {saving ? t.exam.saving : t.exam.saveCorrection}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
