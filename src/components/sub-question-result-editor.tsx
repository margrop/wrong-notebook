"use client";

import { useId, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PracticeResultPicker } from "@/components/practice-result-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { MAX_SUB_RESULT_SCORE, normalizeSubResultScore } from "@/lib/question/sub-results";
import type { SubQuestion } from "@/lib/question/sub-questions";
import type { PracticeResult } from "@/types/api";

/** 试卷录入草稿：整题结果，或多小问逐问草稿 */
export interface ExamResultDraft {
    cropId?: string;
    comment?: string;
    score?: number;
    result?: PracticeResult | null;
    subResults?: SubQuestionResultDraft[];
}

/** 逐小问录入的草稿；得分保留输入文本，保存时再校验 */
export interface SubQuestionResultDraft {
    index: number;
    result: PracticeResult | null;
    score: string;
    wrongAnswerText: string;
    mistakeAnalysis: string;
}

interface SubQuestionResultEditorProps {
    questions: SubQuestion[];
    value: SubQuestionResultDraft[];
    onChange: (value: SubQuestionResultDraft[]) => void;
    disabled?: boolean;
    /** 显示每小问得分输入（试卷录入时与单题分值配合） */
    showScore?: boolean;
    /** 显示各小问的答案；录入前需要自己判题时可关闭 */
    showAnswer?: boolean;
    /** 按小问 AI 判题；传入后显示作答输入与判题按钮，结果可手动修改 */
    onGradeSub?: (index: number, userAnswer: string) => Promise<{ correct: boolean; reason: string }>;
}

/** 创建空白草稿：每个小问都需要标记结果后才能保存 */
export function createSubQuestionResultDraft(questions: SubQuestion[]): SubQuestionResultDraft[] {
    return questions.map((question) => ({
        index: question.index,
        result: null,
        score: "",
        wrongAnswerText: "",
        mistakeAnalysis: "",
    }));
}

/** 草稿转接口负载；有未标记的小问时返回 null */
export function draftToSubResultsPayload(value: SubQuestionResultDraft[]) {
    if (value.some((item) => item.result === null)) return null;
    return value.map((item) => ({
        index: item.index,
        result: item.result,
        score: item.score.trim() === "" ? null : normalizeSubResultScore(Number(item.score)),
        wrongAnswerText: item.wrongAnswerText.trim() || null,
        mistakeAnalysis: item.mistakeAnalysis.trim() || null,
    }));
}

/** 草稿中已设分值的合计，用于显示整题得分 */
export function draftScoreTotal(value: SubQuestionResultDraft[]): number | null {
    const scores = value
        .map((item) => item.score.trim() === "" ? null : normalizeSubResultScore(Number(item.score)))
        .filter((score): score is number => score !== null);
    return scores.length === 0 ? null : Math.round(scores.reduce((total, score) => total + score, 0) * 10) / 10;
}

/** 逐小问录入结果：每题结果可独立标记，得分与错因可选 */
export function SubQuestionResultEditor({
    questions,
    value,
    onChange,
    disabled,
    showScore,
    showAnswer,
    onGradeSub,
}: SubQuestionResultEditorProps) {
    const { t } = useLanguage();
    const idPrefix = useId();
    const [answers, setAnswers] = useState<Record<number, string>>({});
    const [gradingIndex, setGradingIndex] = useState<number | null>(null);
    const [gradeErrors, setGradeErrors] = useState<Record<number, string>>({});

    const update = (index: number, patch: Partial<SubQuestionResultDraft>) => {
        onChange(value.map((item) => (item.index === index ? { ...item, ...patch } : item)));
    };

    const grade = async (index: number) => {
        if (!onGradeSub || !answers[index]?.trim()) return;
        setGradingIndex(index);
        setGradeErrors((current) => ({ ...current, [index]: "" }));
        try {
            const graded = await onGradeSub(index, answers[index].trim());
            update(index, {
                result: graded.correct ? "correct" : "wrong",
                wrongAnswerText: answers[index].trim(),
                mistakeAnalysis: graded.reason,
            });
        } catch {
            setGradeErrors((current) => ({ ...current, [index]: t.subQuestionResults.gradeFailed }));
        } finally {
            setGradingIndex(null);
        }
    };

    return (
        <div className="space-y-3">
            {questions.map((question) => {
                const draft = value.find((item) => item.index === question.index);
                if (!draft) return null;
                return (
                    <section key={question.index} className="space-y-2 rounded-md border p-3">
                        <h4 className="text-sm font-semibold">
                            {t.subQuestionResults.item.replace("{index}", String(question.index))}
                        </h4>
                        <MarkdownRenderer content={question.stem} />
                        {showAnswer && question.answer && (
                            <div className="space-y-1">
                                <div className="text-sm font-medium text-primary">{t.detail.subQuestions.answer}</div>
                                <MarkdownRenderer content={question.answer} />
                            </div>
                        )}
                        {onGradeSub && (
                            <div className="flex flex-col gap-2 sm:flex-row">
                                <Input
                                    value={answers[question.index] ?? ""}
                                    onChange={(event) => setAnswers((current) => ({ ...current, [question.index]: event.target.value }))}
                                    placeholder={t.subQuestionResults.answerPlaceholder}
                                    disabled={disabled || gradingIndex === question.index}
                                    className="flex-1"
                                />
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => void grade(question.index)}
                                    disabled={disabled || !answers[question.index]?.trim() || gradingIndex !== null}
                                >
                                    {gradingIndex === question.index ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}
                                    {gradingIndex === question.index ? t.subQuestionResults.grading : t.subQuestionResults.grade}
                                </Button>
                            </div>
                        )}
                        {gradeErrors[question.index] && (
                            <p className="text-xs text-destructive">{gradeErrors[question.index]}</p>
                        )}
                        <PracticeResultPicker
                            value={draft.result}
                            onChange={(result) => update(question.index, { result })}
                            disabled={disabled}
                            size="sm"
                        />
                        {showScore && (
                            <span className="inline-flex items-center gap-1.5">
                                <label className="text-xs text-muted-foreground" htmlFor={`${idPrefix}-sub-score-${question.index}`}>
                                    {t.subQuestionResults.score}
                                </label>
                                <Input
                                    id={`${idPrefix}-sub-score-${question.index}`}
                                    type="number" inputMode="decimal"
                                    min={0}
                                    max={MAX_SUB_RESULT_SCORE}
                                    step={0.1}
                                    value={draft.score}
                                    onChange={(event) => update(question.index, { score: event.target.value })}
                                    placeholder={t.subQuestionResults.scorePlaceholder}
                                    disabled={disabled}
                                    className="h-7 w-20 text-sm"
                                />
                            </span>
                        )}
                        {draft.result === "wrong" && (
                            <Textarea
                                value={draft.mistakeAnalysis}
                                onChange={(event) => update(question.index, { mistakeAnalysis: event.target.value })}
                                placeholder={t.subQuestionResults.reasonPlaceholder}
                                rows={2}
                                disabled={disabled}
                                className="text-sm"
                            />
                        )}
                    </section>
                );
            })}
        </div>
    );
}
