"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, Loader2, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ExamAttemptList } from "@/components/exam/exam-attempt-list";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PracticeResultPicker } from "@/components/practice-result-picker";
import { QuestionFigure } from "@/components/question-figure";
import { FigureScaleEditor } from "@/components/error-detail/figure-scale-editor";
import { ImageViewer } from "@/components/error-detail/image-viewer";
import { ExamQuestionRegenerate } from "@/components/exam/exam-question-regenerate";
import { ExamQuestionScoreInput } from "@/components/exam/exam-question-score-input";
import { SubQuestionResultEditor, createSubQuestionResultDraft } from "@/components/sub-question-result-editor";
import { apiClient } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import { toast } from "@/lib/feedback";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuestionNo } from "@/contexts/QuestionNumberingContext";
import { stripFigureDescriptions } from "@/lib/question/question-similarity";
import { resolveQuestionDifficulty, resolveQuestionMode } from "@/lib/exam/exam-types";
import { cn } from "@/lib/utils";
import type { FigureAlign, FigureSource } from "@/lib/figure-scale";
import type { ExamAttemptPatch } from "@/components/exam/exam-attempt-list";
import type { ExamResultDraft, SubQuestionResultDraft } from "@/components/sub-question-result-editor";
import type { ExamGradingResponse, ExamMode, ExamQuestionDetail, PracticeResult } from "@/types/api";

/** 试卷逐小问 AI 判题超时，与练习判题一致 */
const EXAM_SUB_GRADE_TIMEOUT = 180000;

interface ExamQuestionCardProps {
    paperId: string;
    paperMode?: ExamMode;
    paperDifficulty?: string;
    question: ExamQuestionDetail;
    /** 显示题号；缺省用卷内 order。按题型分大题时为全卷连续编号 */
    displayNumber?: number;
    /** 录入模式下的待保存结果；undefined 表示非录入模式 */
    editingResult?: ExamResultDraft | null;
    /** 单问题目：标记整题结果 */
    onResultChange?: (result: PracticeResult) => void;
    /** 多小问题目：保存逐问草稿，整题结果由服务端汇总 */
    onSubResultChange?: (draft: SubQuestionResultDraft[]) => void;
    /** 删除某次作答记录（撤销判定） */
    onDeleteAttempt?: (attemptId: string) => void;
    /** 人工修正某次作答的判定、得分与评语 */
    onUpdateAttempt?: (attemptId: string, patch: ExamAttemptPatch) => Promise<void>;
    /** 单题重新生成完成后回调 */
    onRegenerated?: () => void;
    /** 统一调整全卷配图比例时的临时预览值 */
    previewFigureScale?: number | null;
    /** 统一调整全卷配图位置时的临时预览值 */
    previewFigureAlign?: FigureAlign | null;
    /** 单题保存配图显示与打印比例、位置 */
    onSaveFigureScale?: (questionId: string, figureScale: number, figureAlign: FigureAlign) => Promise<void>;
    /** 单题切换配图来源（原图 / AI 重绘 / 上传配图） */
    onSaveFigureSource?: (questionId: string, source: FigureSource) => Promise<void>;
    /** 单题保存分值；null 表示清空该题分值 */
    onSaveScore?: (questionId: string, score: number | null) => Promise<void>;
    /** 答案与解析初始展开（管理员视角不受限） */
    defaultShowAnswer?: boolean;
    /** 答题卡跳转后短暂高亮 */
    highlighted?: boolean;
}

export function ExamQuestionCard({
    paperId,
    paperMode,
    paperDifficulty,
    question,
    displayNumber,
    editingResult,
    onResultChange,
    onSubResultChange,
    onDeleteAttempt,
    onUpdateAttempt,
    onRegenerated,
    previewFigureScale,
    previewFigureAlign,
    onSaveFigureScale,
    onSaveFigureSource,
    onSaveScore,
    defaultShowAnswer = false,
    highlighted = false,
}: ExamQuestionCardProps) {
    const { t, language } = useLanguage();
    const questionNo = useQuestionNo();
    const sourceNo = questionNo({ shortId: question.sourceShortId, seqNo: question.sourceSeqNo }) ?? question.sourceShortId;
    const [showAnswer, setShowAnswer] = useState(defaultShowAnswer);
    const [grading, setGrading] = useState(false);
    /** 点击作答切图后放大查看的图像；null 表示查看器关闭 */
    const [viewerSrc, setViewerSrc] = useState<string | null>(null);
    const isEditing = editingResult !== undefined;
    const effectiveMode = resolveQuestionMode(question.mode, paperMode ?? "generate");
    const difficultyLabels = t.practice.difficulty as Record<string, string>;
    const variantDifficultyLabel = effectiveMode === "generate"
        ? (difficultyLabels[resolveQuestionDifficulty(question.difficulty, paperDifficulty)] || "")
        : "";
    // AI 错误码（如 AI_AUTH_ERROR: ...）映射为界面提示
    const errorText = (() => {
        if (!question.error) return "";
        if (question.error === "SOURCE_DELETED") return t.exam.sourceDeleted;
        const code = question.error.split(":")[0].trim();
        const mapped = (t.errors as Record<string, unknown>)[code];
        return typeof mapped === "string" ? mapped : question.error;
    })();

    /** 单题 AI 批改：用本题已切出的作答图判定，成功后刷新试卷详情 */
    const gradeQuestion = async () => {
        if (grading) return;
        setGrading(true);
        try {
            const result = await apiClient.post<ExamGradingResponse>(`/api/exams/${paperId}/grade`, {
                questionIds: [question.id],
                language,
            }, { timeout: 180000, recoverable: true });
            if (result.graded.length > 0) {
                toast.success(t.exam.aiGradeDone.replace("{count}", String(result.graded.length)));
                onRegenerated?.();
            } else {
                const failure = result.failures[0];
                const mapped = failure ? (t.errors as Record<string, unknown>)[failure.code] : undefined;
                toast.error(typeof mapped === "string" ? mapped : t.exam.aiGradeFailed);
            }
        } catch (error) {
            toast.error(getApiErrorMessage(error) || t.exam.aiGradeFailed);
        } finally {
            setGrading(false);
        }
    };

    return (
        <Card
            id={`exam-question-${question.id}`}
            className={cn(
                "scroll-mt-24 transition-shadow",
                highlighted && "ring-2 ring-primary ring-offset-2",
            )}
        >
            <CardContent className="space-y-3 pt-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold">{displayNumber ?? question.order}.</span>
                    {question.errorItemId ? (
                        <Link href={`/error-items/${question.errorItemId}`} className="font-mono text-xs text-primary hover:underline">
                            {t.exam.source} {sourceNo}
                        </Link>
                    ) : (
                        <span className="font-mono text-xs text-muted-foreground">
                            {sourceNo} · {t.exam.sourceDeleted}
                        </span>
                    )}
                    {question.notebookName && <Badge variant="secondary">{question.notebookName}</Badge>}
                    <Badge variant="outline">
                        {effectiveMode === "original"
                            ? t.exam.questionModeOriginal
                            : variantDifficultyLabel
                                ? `${t.exam.questionModeVariant} · ${variantDifficultyLabel}`
                                : t.exam.questionModeVariant}
                    </Badge>
                    {onSaveScore && (
                        <span className="ml-auto">
                            <ExamQuestionScoreInput
                                questionId={question.id}
                                score={question.score ?? null}
                                disabled={isEditing}
                                onSave={onSaveScore}
                            />
                        </span>
                    )}
                </div>

                {question.attempts.length > 0 && (
                    <ExamAttemptList
                        attempts={question.attempts}
                        onDelete={onDeleteAttempt ?? (() => undefined)}
                        onUpdate={onUpdateAttempt ?? (async () => undefined)}
                    />
                )}

                {(question.answerCrops?.length ?? 0) > 0 && (
                    <div className="space-y-1">
                        <p className="text-xs font-medium text-muted-foreground">{t.exam.answerUpload.answerImage}</p>
                        <div className="flex flex-wrap gap-2">
                            {question.answerCrops!.map((crop) => (
                                <button
                                    key={crop.id}
                                    type="button"
                                    aria-label={t.exam.answerUpload.viewCrop}
                                    title={t.exam.answerUpload.viewCrop}
                                    className="rounded border transition-shadow hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                                    onClick={() => setViewerSrc(crop.image)}
                                >
                                    <img
                                        src={crop.image}
                                        alt={t.exam.answerUpload.answerImage}
                                        className="max-h-40 max-w-full rounded object-contain"
                                    />
                                </button>
                            ))}
                        </div>
                        {!isEditing && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void gradeQuestion()}
                                disabled={grading}
                            >
                                {grading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1 h-3.5 w-3.5" />}
                                {grading ? t.exam.aiGrading : t.exam.aiGradeQuestion}
                            </Button>
                        )}
                    </div>
                )}

                {question.status === "pending" && (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {t.exam.questionPending}
                    </p>
                )}
                {question.status === "failed" && (
                    <p className="text-sm text-destructive">{t.exam.questionFailed}{errorText ? `${t.common.colon}${errorText}` : ""}</p>
                )}
                {question.status === "ready" && question.questionText && (
                    <>
                        <MarkdownRenderer content={question.figureSvg || question.figureImage || question.figureUploadImage
                            ? stripFigureDescriptions(question.questionText)
                            : question.questionText} />
                        {onSaveFigureScale ? (
                            <FigureScaleEditor
                                key={`${question.id}-${question.figureScale ?? 100}-${question.figureAlign ?? "center"}-${question.figureSource ?? "svg"}`}
                                svg={question.figureSvg}
                                image={question.figureImage}
                                uploadImage={question.figureUploadImage}
                                source={question.figureSource}
                                scale={question.figureScale}
                                align={question.figureAlign}
                                previewScaleOverride={previewFigureScale}
                                previewAlignOverride={previewFigureAlign}
                                onSave={(figureScale, figureAlign) => onSaveFigureScale(question.id, figureScale, figureAlign)}
                                onSaveSource={onSaveFigureSource
                                    ? (source) => onSaveFigureSource(question.id, source)
                                    : undefined}
                            />
                        ) : (
                            <QuestionFigure
                                svg={question.figureSvg}
                                image={question.figureImage}
                                uploadImage={question.figureUploadImage}
                                source={question.figureSource}
                                scale={previewFigureScale ?? question.figureScale}
                                align={previewFigureAlign ?? question.figureAlign}
                            />
                        )}
                        <button
                            type="button"
                            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                            onClick={() => setShowAnswer(!showAnswer)}
                        >
                            {showAnswer ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            {t.exam.showAnswer}
                        </button>
                        {showAnswer && (
                            <div className="space-y-2 rounded-md bg-muted/40 p-3">
                                {question.answerText && <MarkdownRenderer content={question.answerText} className="font-semibold" />}
                                {question.analysis && <MarkdownRenderer content={question.analysis} />}
                            </div>
                        )}
                    </>
                )}

                {!isEditing && onRegenerated && (
                    <ExamQuestionRegenerate
                        paperId={paperId}
                        paperMode={paperMode}
                        paperDifficulty={paperDifficulty}
                        question={question}
                        onDone={onRegenerated}
                    />
                )}

                {isEditing && question.status === "ready" && question.errorItemId && (
                    (question.subQuestions?.length ?? 0) > 0 ? (
                        <SubQuestionResultEditor
                            questions={question.subQuestions ?? []}
                            value={editingResult?.subResults ?? createSubQuestionResultDraft(question.subQuestions ?? [])}
                            onChange={onSubResultChange ?? (() => undefined)}
                            showScore={question.score !== null && question.score !== undefined}
                            onGradeSub={effectiveMode === "original" ? async (subQuestionIndex, userAnswer) => {
                                const graded = await apiClient.post<{ correct: boolean; reason: string }>("/api/practice/grade", {
                                    errorItemId: question.errorItemId,
                                    subQuestionIndex,
                                    userAnswer,
                                }, { timeout: EXAM_SUB_GRADE_TIMEOUT, recoverable: true });
                                return graded;
                            } : undefined}
                        />
                    ) : (
                        onResultChange && <PracticeResultPicker value={editingResult?.result ?? null} onChange={onResultChange} size="sm" />
                    )
                )}
            </CardContent>
            <ImageViewer src={viewerSrc} onClose={() => setViewerSrc(null)} />
        </Card>
    );
}
