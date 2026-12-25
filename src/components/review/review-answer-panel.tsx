"use client";

import { CheckCircle, Eye, Loader2, XCircle } from "lucide-react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { SubQuestionResultEditor, createSubQuestionResultDraft } from "@/components/sub-question-result-editor";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import type { SubQuestionResultDraft } from "@/components/sub-question-result-editor";
import type { DueReviewItem, PracticeResult } from "@/types/api";
import type { SubQuestion } from "@/lib/question/sub-questions";

const REVIEW_AI_TIMEOUT = 180000;

interface ReviewAnswerPanelProps {
    item: DueReviewItem;
    subQuestions: SubQuestion[];
    revealed: boolean;
    onReveal: () => void;
    wrongMode: boolean;
    onEnterWrongMode: () => void;
    reason: string;
    onReasonChange: (value: string) => void;
    saving: boolean;
    subDraft: SubQuestionResultDraft[];
    onSubDraftChange: (value: SubQuestionResultDraft[]) => void;
    onRecord: (result: PracticeResult, mistakeAnalysis?: string) => void;
    onRecordSubResults: () => void;
}

/**
 * 顺序复习答案展开与作答判定面板（纯展示子组件）。
 */
export function ReviewAnswerPanel({
    item,
    subQuestions,
    revealed,
    onReveal,
    wrongMode,
    onEnterWrongMode,
    reason,
    onReasonChange,
    saving,
    subDraft,
    onSubDraftChange,
    onRecord,
    onRecordSubResults,
}: ReviewAnswerPanelProps) {
    const { t, language } = useLanguage();

    if (!revealed) {
        return (
            <div className="flex justify-center">
                <Button variant="outline" onClick={onReveal}>
                    <Eye className="mr-2 h-4 w-4" />
                    {t.review.sessionReveal}
                </Button>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="rounded-lg border bg-muted/40 p-4">
                <h4 className="mb-1 font-semibold text-green-600">{t.practice.correctAnswer}</h4>
                <MarkdownRenderer content={item.answerText} className="font-semibold" />
            </div>
            {item.analysis && (
                <div className="rounded-lg border p-4">
                    <h4 className="mb-1 font-semibold">{t.practice.detailedAnalysis}</h4>
                    <MarkdownRenderer content={item.analysis} />
                </div>
            )}
            {subQuestions.length > 0 ? (
                <div className="space-y-3">
                    <SubQuestionResultEditor
                        questions={subQuestions}
                        value={subDraft.length > 0 ? subDraft : createSubQuestionResultDraft(subQuestions)}
                        onChange={onSubDraftChange}
                        disabled={saving}
                        onGradeSub={async (subQuestionIndex, userAnswer) => {
                            return apiClient.post<{ correct: boolean; reason: string }>(
                                "/api/practice/grade",
                                {
                                    errorItemId: item.id,
                                    subQuestionIndex,
                                    userAnswer,
                                    language,
                                },
                                { timeout: REVIEW_AI_TIMEOUT, recoverable: true },
                            );
                        }}
                    />
                    <div className="flex justify-end">
                        <Button onClick={onRecordSubResults} disabled={saving}>
                            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            {t.review.sessionSaveSubResults}
                        </Button>
                    </div>
                </div>
            ) : (
                <>
                    <div className="flex flex-col justify-center gap-2 sm:flex-row">
                        <Button
                            onClick={() => onRecord("correct")}
                            disabled={saving}
                            className="bg-green-600 hover:bg-green-700"
                        >
                            <CheckCircle className="mr-2 h-4 w-4" />
                            {t.review.sessionCorrect}
                        </Button>
                        <Button
                            variant="outline"
                            onClick={onEnterWrongMode}
                            disabled={saving}
                            className="border-red-300 text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                            <XCircle className="mr-2 h-4 w-4" />
                            {t.review.sessionWrong}
                        </Button>
                    </div>
                    {wrongMode && (
                        <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                            <label htmlFor="review-wrong-reason" className="text-sm font-medium">
                                {t.review.sessionReason}
                            </label>
                            <div className="flex flex-wrap gap-1.5" data-testid="review-quick-reasons">
                                {t.review.quickReasons.map((chip) => (
                                    <Button
                                        key={chip}
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={saving}
                                        data-testid="quick-reason-chip"
                                        className="h-7 rounded-full px-2.5 text-xs"
                                        onClick={() => {
                                            const trimmed = reason.trim();
                                            if (!trimmed) {
                                                onReasonChange(chip);
                                            } else if (!trimmed.includes(chip)) {
                                                const sep = language === "zh" ? "、" : ", ";
                                                onReasonChange(`${trimmed}${sep}${chip}`);
                                            }
                                        }}
                                    >
                                        {chip}
                                    </Button>
                                ))}
                            </div>
                            <Textarea
                                id="review-wrong-reason"
                                value={reason}
                                onChange={(event) => onReasonChange(event.target.value)}
                                placeholder={t.review.sessionReasonPlaceholder}
                                rows={3}
                                disabled={saving}
                            />
                            <Button
                                onClick={() => onRecord("wrong", reason.trim())}
                                disabled={saving || !reason.trim()}
                            >
                                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                                {t.review.sessionSaveWrong}
                            </Button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}
