"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PracticeResultPicker } from "@/components/practice-result-picker";
import { SubQuestionResultEditor, createSubQuestionResultDraft, draftToSubResultsPayload, draftScoreTotal } from "@/components/sub-question-result-editor";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { splitSubQuestions } from "@/lib/question/sub-questions";
import type { SubQuestionResultDraft } from "@/components/sub-question-result-editor";
import type { PracticeResult } from "@/types/api";

interface PracticeResultCardProps {
    /** 原错题；历史题的原题已删除时为空 */
    errorItemId?: string;
    /** 独立生成题 ID；历史题重复作答时带上，作答记录引用该题 */
    practiceQuestionId?: string;
    /** 根据用户答案自动判题得到的建议结果 */
    suggested: PracticeResult | null;
    question: { questionText: string; answerText: string; analysis: string; subject?: string; figureSvg?: string | null };
    difficulty: string;
    /** 保存成功后刷新历史题的作答记录 */
    onSaved?: () => void;
}

/** 举一反三结束后由用户确认结果并保存 */
export function PracticeResultCard({ errorItemId, practiceQuestionId, suggested, question, difficulty, onSaved }: PracticeResultCardProps) {
    const { t } = useLanguage();
    const subQuestions = splitSubQuestions(question.questionText, question.answerText);
    const [result, setResult] = useState<PracticeResult | null>(suggested);
    const [subDraft, setSubDraft] = useState<SubQuestionResultDraft[]>(() => createSubQuestionResultDraft(subQuestions));
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const subPayload = subQuestions.length > 0 ? draftToSubResultsPayload(subDraft) : null;
    const canSave = subQuestions.length > 0 ? subPayload !== null : result !== null;

    const handleSave = async () => {
        if (!canSave) return;
        setSaving(true);
        setError(null);
        try {
            await apiClient.post("/api/practice/record", {
                ...(errorItemId ? { errorItemId } : {}),
                ...(practiceQuestionId ? { practiceQuestionId } : {}),
                ...(subQuestions.length > 0
                    ? { subResults: subPayload }
                    : { result }),
                difficulty,
                subject: question.subject || null,
                questionText: question.questionText,
                answerText: question.answerText,
                analysis: question.analysis,
                figureSvg: question.figureSvg ?? null,
            });
            setSaved(true);
            onSaved?.();
        } catch (err) {
            frontendLogger.error('[Practice]', 'Failed to save practice result', {
                error: err instanceof Error ? err.message : String(err),
            });
            setError(t.mastery.resultSaveFailed);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card className={saved ? "border-green-500" : "border-primary/40"}>
            <CardHeader>
                <CardTitle className="text-base">{t.mastery.markResult}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
                {subQuestions.length > 0 ? (
                    <>
                        <SubQuestionResultEditor
                            questions={subQuestions}
                            value={subDraft}
                            onChange={setSubDraft}
                            disabled={saved || saving}
                            showAnswer
                        />
                        {draftScoreTotal(subDraft) !== null && (
                            <p className="text-xs text-muted-foreground">
                                {t.subQuestionResults.totalScore.replace("{score}", String(draftScoreTotal(subDraft)))}
                            </p>
                        )}
                        {!saved && !subPayload && (
                            <p className="text-xs text-muted-foreground">{t.subQuestionResults.needAll}</p>
                        )}
                    </>
                ) : (
                    <PracticeResultPicker value={result} onChange={setResult} disabled={saved || saving} />
                )}
                {suggested && !saved && subQuestions.length === 0 && (
                    <p className="text-xs text-muted-foreground">{t.mastery.suggested}</p>
                )}
                {saved ? (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-sm text-green-700 dark:text-green-300">
                        <span className="flex items-center gap-2">
                            <CheckCircle className="h-4 w-4" />
                            {t.mastery.resultSaved}
                        </span>
                        <Link href={errorItemId ? `/error-items/${errorItemId}` : "/practice"} className="text-primary hover:underline sm:ml-auto">
                            {t.mastery.viewQuestion}
                        </Link>
                    </div>
                ) : (
                    <Button onClick={handleSave} disabled={!canSave || saving} className="w-full sm:w-auto">
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        {t.mastery.saveResult}
                    </Button>
                )}
                {error && <p className="text-sm text-destructive">{error}</p>}
            </CardContent>
        </Card>
    );
}
