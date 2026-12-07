"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Loader2, RefreshCw, RotateCcw, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient, ApiError } from "@/lib/api-client";
import { EXAM_DIFFICULTIES, resolveQuestionDifficulty, resolveQuestionMode } from "@/lib/exam/exam-types";
import type { ExamDifficulty } from "@/lib/exam/exam-types";
import { useRunningTask } from "@/lib/hooks/use-running-task";
import { frontendLogger } from "@/lib/frontend-logger";
import { toast, confirmDialog } from "@/lib/feedback";
import type { ExamMode, ExamQuestionDetail } from "@/types/api";

/** 生成题目或完整解答较长，等待上限与重新解答一致 */
const REGENERATE_TIMEOUT_MS = 10 * 60 * 1000;

type RegenerateMode = "question" | "answer" | "original";
type RegeneratedFields = Pick<
    ExamQuestionDetail,
    "status" | "mode" | "difficulty" | "questionText" | "answerText" | "analysis" | "figureSvg" | "error"
>;

interface ExamQuestionRegenerateProps {
    paperId: string;
    paperMode?: ExamMode;
    paperDifficulty?: string;
    question: ExamQuestionDetail;
    onDone: (updated: RegeneratedFields) => void;
}

/**
 * 单题切换与重生成：
 * - 未录入结果且来源错题存在时，可在「原题 ↔ 变式（可选难度）」间双向切换，仅变式消耗 AI 额度；
 * - 已就绪题目随时可重新生成解答。
 */
export function ExamQuestionRegenerate({ paperId, paperMode, paperDifficulty, question, onDone }: ExamQuestionRegenerateProps) {
    const { t, language } = useLanguage();
    const [running, setRunning] = useState<RegenerateMode | null>(null);
    const target = `exam-question:${question.id}:regenerate`;
    const { running: bgRunning, refresh } = useRunningTask(target);
    // 任务结束后（running 从任务对象变为 null）重新加载页面数据，让服务端已写入的结果显示出来
    const prevBgRunning = useRef(false);
    useEffect(() => {
        if (bgRunning) {
            prevBgRunning.current = true;
            return;
        }
        if (prevBgRunning.current) {
            prevBgRunning.current = false;
            onDone({} as RegeneratedFields);
        }
    }, [bgRunning, onDone]);

    const effectiveMode = resolveQuestionMode(question.mode, paperMode ?? "generate");
    const defaultDifficulty = resolveQuestionDifficulty(question.difficulty, paperDifficulty);
    const difficultyLabels = t.practice.difficulty as Record<string, string>;

    const canSwitchQuestion = question.attempts.length === 0 && !!question.errorItemId && question.status !== "pending";
    const canRestoreOriginal = canSwitchQuestion && effectiveMode === "generate";
    const canRegenerateAnswer = question.status === "ready" && !!question.questionText?.trim();
    if (!canSwitchQuestion && !canRegenerateAnswer) return null;

    const run = async (mode: RegenerateMode, difficulty?: ExamDifficulty) => {
        const difficultyLabel = difficulty ? (difficultyLabels[difficulty] || difficulty) : (difficultyLabels[defaultDifficulty] || defaultDifficulty);
        const confirmText = mode === "original"
            ? t.exam.restoreOriginalConfirm
            : mode === "answer"
                ? t.exam.regenerateAnswerConfirm
                : (effectiveMode === "original" ? t.exam.replaceWithVariantConfirm : t.exam.regenerateQuestionConfirm)
                    .replace("{difficulty}", difficultyLabel);
        if (!(await confirmDialog(confirmText))) return;
        setRunning(mode);
        try {
            const payload = mode === "question"
                ? { mode, difficulty: difficulty ?? defaultDifficulty, language }
                : { mode, language };
            const updated = await apiClient.post<RegeneratedFields>(
                `/api/exams/${paperId}/questions/${question.id}/regenerate`,
                payload,
                mode === "original" ? undefined : { timeout: REGENERATE_TIMEOUT_MS, recoverable: true },
            );
            onDone(updated);
        } catch (error) {
            if (error instanceof ApiError && error.status === 409 && (error.data as { code?: string })?.code === "TASK_ALREADY_RUNNING") {
                toast.info(t.errors.TASK_ALREADY_RUNNING);
                await refresh();
            } else {
                const code = (error as { data?: { message?: string } })?.data?.message || "";
                const mapped = (t.errors as Record<string, unknown>)[code];
                frontendLogger.error("[ExamRegenerate]", "Failed to regenerate exam question", { mode, code });
                toast.error(code === "HAS_RESULTS" ? t.exam.regenerateHasResults : typeof mapped === "string" ? mapped : t.exam.regenerateFailed);
            }
        } finally {
            setRunning(null);
        }
    };

    const anyRunning = running !== null || !!bgRunning;

    return (
        <div className="flex flex-wrap gap-1">
            {canSwitchQuestion && (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" disabled={anyRunning}>
                            {anyRunning && running !== "original"
                                ? <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                                : <RefreshCw className="mr-1 h-4 w-4" />}
                            {anyRunning && running !== "original"
                                ? t.exam.regenerating
                                : effectiveMode === "original"
                                    ? t.exam.replaceWithVariant
                                    : t.exam.regenerateQuestion}
                            <ChevronDown className="ml-1 h-3.5 w-3.5" />
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                        {EXAM_DIFFICULTIES.map((level) => (
                            <DropdownMenuItem key={level} onClick={() => void run("question", level)}>
                                {difficultyLabels[level] || level}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            {canRestoreOriginal && (
                <Button variant="ghost" size="sm" onClick={() => void run("original")} disabled={anyRunning}>
                    {running === "original"
                        ? <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                        : <RotateCcw className="mr-1 h-4 w-4" />}
                    {running === "original" ? t.exam.restoringOriginal : t.exam.restoreOriginal}
                </Button>
            )}
            {canRegenerateAnswer && (
                <Button variant="ghost" size="sm" onClick={() => void run("answer")} disabled={anyRunning}>
                    {anyRunning && running === "answer"
                        ? <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                        : <WandSparkles className="mr-1 h-4 w-4" />}
                    {anyRunning && running === "answer" ? t.exam.regenerating : t.exam.regenerateAnswer}
                </Button>
            )}
        </div>
    );
}
