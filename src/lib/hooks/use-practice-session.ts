"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient, ApiError } from "@/lib/api-client";
import { matchAnswer } from "@/lib/answer-match";
import { getApiErrorMessage } from "@/lib/error-message";
import { frontendLogger } from "@/lib/frontend-logger";
import { toast } from "@/lib/feedback";
import { useRunningTask } from "@/lib/hooks/use-running-task";
import { useStoredChoice } from "@/lib/hooks/use-stored-choice";
import type { ParsedQuestion } from "@/lib/ai/types";
import type { LastPractice } from "@/lib/last-practice";
import type { AppConfig, PracticeResult } from "@/types/api";

export type PracticeDifficulty = "easy" | "medium" | "hard" | "harder";
export type PracticeSource = 'ai' | 'bank' | 'bankVariant';

export const PRACTICE_SOURCE_STORAGE_KEY = "practice-source";
export const PRACTICE_DIFFICULTY_STORAGE_KEY = "practice-difficulty";

const PRACTICE_SOURCES: readonly PracticeSource[] = ['ai', 'bank', 'bankVariant'];
const PRACTICE_DIFFICULTIES: readonly PracticeDifficulty[] = ["easy", "medium", "hard", "harder"];

const DEFAULT_TIMEOUT = 180000;

type ItemChoice = {
    source?: PracticeSource;
    difficulty?: PracticeDifficulty;
};

type ItemChoices = Record<string, ItemChoice>;

/** 更新指定错题的来源/难度覆盖，未给出的字段沿用该错题已有的值 */
function mergeItemChoice(choices: ItemChoices, errorItemId: string, patch: ItemChoice): ItemChoices {
    return { ...choices, [errorItemId]: { ...choices[errorItemId], ...patch } };
}

/** AI 错误码对应的提示，未知错误用默认文案 */
const AI_ERROR_KEYS = [
    ['AI_CONNECTION_FAILED', 'aiConnectionFailed'],
    ['AI_RESPONSE_ERROR', 'aiResponseError'],
    ['AI_AUTH_ERROR', 'aiAuth'],
    ['AI_OUTPUT_TRUNCATED', 'AI_OUTPUT_TRUNCATED'],
    ['AI_UNKNOWN_ERROR', 'AI_UNKNOWN_ERROR'],
] as const;

/**
 * 举一反三练习的状态：读取上次生成的题目、生成新题、提交答案（本地比对或 AI 判题）、直接查看答案
 */
export function usePracticeSession(errorItemId: string | null) {
    const { t, language } = useLanguage();

    const [question, setQuestion] = useState<ParsedQuestion | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [showAnswer, setShowAnswer] = useState(false);
    const [userAnswer, setUserAnswer] = useState("");
    const [notes, setNotes] = useState("");
    const [isSubmitted, setIsSubmitted] = useState(false);
    const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
    // AI 判题中；判定依据与失败状态用于在结果中说明
    const [grading, setGrading] = useState(false);
    const [gradeReason, setGradeReason] = useState<string | null>(null);
    const [gradeFailed, setGradeFailed] = useState(false);
    // 浏览器记住的默认来源与难度，供没有练习记录的错题使用
    const [savedDifficulty, saveDifficulty] = useStoredChoice<PracticeDifficulty>(
        PRACTICE_DIFFICULTY_STORAGE_KEY, PRACTICE_DIFFICULTIES, "medium",
    );
    const [savedSource, saveSource] = useStoredChoice<PracticeSource>(
        PRACTICE_SOURCE_STORAGE_KEY, PRACTICE_SOURCES, "ai",
    );
    // 每道错题自己的覆盖值：上次生成的练习优先于浏览器默认值
    const [itemChoices, setItemChoices] = useState<ItemChoices>({});
    const currentChoice = errorItemId ? itemChoices[errorItemId] : undefined;
    const difficulty = currentChoice?.difficulty ?? savedDifficulty;
    // 出题来源：ai 按错题生成变式题，bank 从真题库按知识点选题，bankVariant 先选题库题目再生成变式题
    const source = currentChoice?.source ?? savedSource;
    // 生成当前题目时使用的难度（下拉框改动后不影响已生成题目的记录）
    const [generatedDifficulty, setGeneratedDifficulty] = useState<string>("medium");
    // 每生成一道新题递增，用于重置结果卡片
    const [questionVersion, setQuestionVersion] = useState(0);
    const [config, setConfig] = useState<AppConfig | null>(null);
    // 当前题目的生成时间；读取暂存题目期间不显示生成按钮，避免闪烁
    const [generatedAt, setGeneratedAt] = useState<string | null>(null);
    const [loadingCached, setLoadingCached] = useState(true);

    const setDifficulty = (value: PracticeDifficulty) => {
        saveDifficulty(value);
        if (!errorItemId) return;
        setItemChoices(prev => mergeItemChoice(prev, errorItemId, { difficulty: value }));
    };

    const setSource = (value: PracticeSource) => {
        saveSource(value);
        if (!errorItemId) return;
        setItemChoices(prev => mergeItemChoice(prev, errorItemId, { source: value }));
    };

    useEffect(() => {
        apiClient.get<AppConfig>("/api/settings")
            .then(setConfig)
            .catch(err => frontendLogger.error('[Practice]', 'Failed to fetch config', { error: err }));
    }, []);

    // 进入页面时先读取该错题最近一次生成的题目，有则直接显示
    useEffect(() => {
        if (!errorItemId) return;
        let cancelled = false;
        apiClient.get<{ practice: LastPractice | null }>(`/api/practice/generate?errorItemId=${encodeURIComponent(errorItemId)}`)
            .then(({ practice }) => {
                if (cancelled || !practice) return;
                setQuestion(prev => prev ?? {
                    questionText: practice.questionText,
                    answerText: practice.answerText,
                    analysis: practice.analysis,
                    subject: (practice.subject || "其他") as ParsedQuestion["subject"],
                    knowledgePoints: [],
                    wrongAnswerText: "",
                    mistakeAnalysis: "",
                    mistakeStatus: "unknown",
                    requiresImage: false,
                    figureSvg: practice.figureSvg ?? null,
                });
                setItemChoices(prev => mergeItemChoice(prev, errorItemId, {
                    difficulty: practice.difficulty,
                    source: practice.source ?? 'ai',
                }));
                setGeneratedDifficulty(practice.difficulty);
                setGeneratedAt(practice.generatedAt);
            })
            .catch(err => frontendLogger.warn('[Practice]', 'Failed to load last practice question', {
                error: err instanceof Error ? err.message : String(err),
            }))
            .finally(() => {
                if (!cancelled) setLoadingCached(false);
            });
        return () => { cancelled = true; };
    }, [errorItemId]);

    const timeout = config?.timeouts?.analyze || DEFAULT_TIMEOUT;

    // 按目标防重复：同一错题同一时刻只允许一个「举一反三」任务
    const target = errorItemId ? `error-item:${errorItemId}:practice` : null;
    const { running: taskRunning, refresh } = useRunningTask(target);
    // 任务结束后重新加载该错题最近一次生成的题目（结果已由服务端写入数据库）
    const wasRunning = useRef(false);
    useEffect(() => {
        if (!errorItemId) return;
        if (taskRunning) {
            wasRunning.current = true;
            return;
        }
        if (wasRunning.current) {
            wasRunning.current = false;
            apiClient.get<{ practice: LastPractice | null }>(`/api/practice/generate?errorItemId=${encodeURIComponent(errorItemId)}`)
                .then(({ practice }) => {
                    if (!practice) return;
                    setQuestion(prev => prev ?? {
                        questionText: practice.questionText,
                        answerText: practice.answerText,
                        analysis: practice.analysis,
                        subject: (practice.subject || "其他") as ParsedQuestion["subject"],
                        knowledgePoints: [],
                        wrongAnswerText: "",
                        mistakeAnalysis: "",
                        mistakeStatus: "unknown",
                        requiresImage: false,
                        figureSvg: practice.figureSvg ?? null,
                    });
                    setItemChoices(prev => mergeItemChoice(prev, errorItemId, {
                        difficulty: practice.difficulty,
                        source: practice.source ?? 'ai',
                    }));
                    setGeneratedAt(practice.generatedAt);
                })
                .catch(err => frontendLogger.warn('[Practice]', 'Failed to reload last practice question', { error: err }));
        }
    }, [taskRunning, errorItemId]);

    const generateQuestion = async () => {
        if (!errorItemId) return;

        setLoading(true);
        setError(null);
        setUserAnswer("");
        setNotes("");
        setIsSubmitted(false);
        setIsCorrect(null);
        setGradeReason(null);
        setGradeFailed(false);
        setShowAnswer(false);
        try {
            frontendLogger.info('[Practice]', 'Generating question', { timeout });
            const data = await apiClient.post<ParsedQuestion & { generatedAt?: string; practiceQuestionId?: string | null; saved?: boolean }>("/api/practice/generate", {
                errorItemId,
                language,
                difficulty,
                source,
            }, { timeout, recoverable: true });
            setQuestion(data);
            setGeneratedDifficulty(difficulty);
            setGeneratedAt(data.generatedAt ?? null);
            setQuestionVersion(v => v + 1);
            if (data.saved === false) toast.error(t.practice.errors?.saveFailed || t.mastery.resultSaveFailed);
        } catch (err) {
            if (err instanceof ApiError && err.status === 409 && (err.data as { code?: string })?.code === "TASK_ALREADY_RUNNING") {
                toast.info(t.errors.TASK_ALREADY_RUNNING);
                await refresh();
            } else {
                frontendLogger.error('[Practice]', 'Failed to generate practice question', { error: err });
                const msg = getApiErrorMessage(err) || "";
                const matched = AI_ERROR_KEYS.find(([code]) => msg.includes(code));
                const fallback = t.practice.errors?.default || "Failed to generate";
                setError(msg.includes('BANK_NO_MATCH') ? (t.practice.errors?.bankNoMatch || fallback) : ((matched && t.errors?.[matched[1]]) || fallback));
            }
        } finally {
            setLoading(false);
        }
    };

    // 不要求过程且本地能确定答案一致时直接判对；需要论证或无法比对时交给 AI，失败时由用户选择结果
    const submitAnswer = async () => {
        if (!userAnswer.trim() || !question || !errorItemId) return;

        setIsSubmitted(true);
        if (matchAnswer(userAnswer, question.answerText, question.questionText)) {
            setIsCorrect(true);
            setShowAnswer(true);
            return;
        }

        setGrading(true);
        try {
            const graded = await apiClient.post<{ correct: boolean; reason: string }>("/api/practice/grade", {
                errorItemId,
                userAnswer,
                language,
            }, { timeout, recoverable: true });
            setIsCorrect(graded.correct);
            setGradeReason(graded.reason);
        } catch (err) {
            frontendLogger.warn('[Practice]', 'Failed to grade answer', { error: err });
            setIsCorrect(null);
            setGradeFailed(true);
        } finally {
            setGrading(false);
            setShowAnswer(true);
        }
    };

    // 不作答直接看答案，由用户自己判定结果
    const revealAnswer = () => {
        setIsSubmitted(true);
        setIsCorrect(null);
        setShowAnswer(true);
    };

    const suggestedResult: PracticeResult | null = isCorrect === null ? null : isCorrect ? "correct" : "wrong";

    return {
        question, loading: loading || !!taskRunning, loadingCached, error, generatedAt,
        difficulty, setDifficulty, generatedDifficulty, questionVersion,
        source, setSource,
        userAnswer, setUserAnswer, notes, setNotes,
        isSubmitted, isCorrect, grading, gradeReason, gradeFailed, showAnswer, suggestedResult,
        generateQuestion, submitAnswer, revealAnswer,
    };
}
