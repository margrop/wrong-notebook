"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { answeredDateToISOString, formatDateTime } from "@/lib/date-time";
import { createSubQuestionResultDraft, draftToSubResultsPayload } from "@/components/sub-question-result-editor";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient, ApiError } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import { useApiQuery } from "@/lib/hooks/use-api-query";
import { useRunningTask } from "@/lib/hooks/use-running-task";
import { resolveExamBackUrl } from "@/lib/exam/exam-navigation";
import type { FigureAlign, FigureSource } from "@/lib/figure-scale";
import type { ExamAttemptPatch } from "@/components/exam/exam-attempt-list";
import type { ExamResultDraft } from "@/components/sub-question-result-editor";
import type { ExamGradingResponse, ExamPaperDetail } from "@/types/api";
import { confirmDialog, toast } from "@/lib/feedback";

const POLL_INTERVAL_MS = 3000;

/**
 * 试卷详情数据与交互状态 Hook：基于 useApiQuery 管理拉取、轮询与本地乐观更新，
 * 封装作答录入、AI 批量批改、失败重试、标题/配图/分值/分组保存等操作。
 */
export function useExamDetail(paperId: string, returnTo: string | null) {
    const { timeZone } = useTimeZone();
    const router = useRouter();
    const { t, language } = useLanguage();

    const [isGenerating, setIsGenerating] = useState(false);
    const {
        data: paper,
        error: loadError,
        mutate: mutatePaper,
        refetch,
    } = useApiQuery<ExamPaperDetail>(`/api/exams/${paperId}`, {
        staleTime: 0,
        refreshInterval: isGenerating ? POLL_INTERVAL_MS : 0,
    });

    const paperStatus = paper?.status;
    if ((paperStatus === "generating") !== isGenerating) {
        setIsGenerating(paperStatus === "generating");
    }

    const [draft, setDraft] = useState<Record<string, ExamResultDraft> | null>(null);
    const [takenAt, setTakenAt] = useState(formatDateTime(new Date(), "yyyy-MM-dd", timeZone));
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [retrying, setRetrying] = useState(false);
    const [savingGroupByType, setSavingGroupByType] = useState(false);
    const [editingTitle, setEditingTitle] = useState(false);
    const [titleDraft, setTitleDraft] = useState("");
    const [savingTitle, setSavingTitle] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [uniformPreview, setUniformPreview] = useState<{ scale: number | null; align: FigureAlign | null }>({
        scale: null,
        align: null,
    });
    const [answerUploadOpen, setAnswerUploadOpen] = useState(false);
    const [gradingAll, setGradingAll] = useState(false);

    const retryTarget = `exam-paper:${paperId}:generate`;
    const { running: retryRunning, refresh: refreshRetryTask } = useRunningTask(retryTarget);

    const load = useCallback(async () => {
        await refetch();
    }, [refetch]);

    const backUrl = resolveExamBackUrl(paper?.subjectIds, returnTo);
    const notFound = Boolean(loadError && !paper);

    const readyCount = paper ? paper.questions.filter((q) => q.status === "ready").length : 0;
    const gradedCount = paper ? paper.questions.filter((q) => q.status === "ready" && q.attempts.length > 0).length : 0;
    const hasFailed = paper ? paper.questions.some((q) => q.status === "failed") : false;
    const recordable = paper ? paper.questions.filter((q) => q.status === "ready" && q.errorItemId) : [];
    const figureQuestions = paper ? paper.questions.filter((q) => q.status === "ready" && Boolean(q.figureSvg || q.figureImage)) : [];
    const gradeableCount = paper
        ? paper.questions.filter((q) => q.status === "ready" && (q.answerCrops?.length ?? 0) > 0 && q.attempts.length === 0).length
        : 0;

    const isDraftSelected = (question: typeof recordable[number]) => {
        const entry = draft?.[question.id];
        if (!entry) return false;
        if ((question.subQuestions?.length ?? 0) > 0) {
            return draftToSubResultsPayload(entry.subResults ?? createSubQuestionResultDraft(question.subQuestions ?? [])) !== null;
        }
        return Boolean(entry.result);
    };
    const selectedCount = draft ? recordable.filter(isDraftSelected).length : 0;

    const startRecording = () => {
        setMessage(null);
        setDraft({});
        setTakenAt(formatDateTime(new Date(), "yyyy-MM-dd", timeZone));
    };

    const saveResults = async () => {
        if (!paper || !draft || selectedCount === 0) return;
        const ungradedCount = recordable.length - selectedCount;
        if (ungradedCount > 0) {
            const confirmed = await confirmDialog(
                t.exam.ungradedSaveConfirm.replace("{count}", String(ungradedCount)),
            );
            if (!confirmed) return;
        }
        setSaving(true);
        setMessage(null);
        try {
            await apiClient.post(`/api/exams/${paper.id}/results`, {
                takenAt: answeredDateToISOString(takenAt, timeZone),
                results: recordable
                    .filter(isDraftSelected)
                    .map((question) => {
                        const entry = draft[question.id];
                        if ((question.subQuestions?.length ?? 0) > 0) {
                            return {
                                questionId: question.id,
                                subResults: draftToSubResultsPayload(entry.subResults ?? createSubQuestionResultDraft(question.subQuestions ?? [])),
                            };
                        }
                        return { questionId: question.id, result: entry.result ?? null };
                    }),
            });
            setDraft(null);
            setMessage(t.exam.resultsSaved);
            await load();
        } catch {
            setMessage(t.exam.resultsSaveFailed);
        } finally {
            setSaving(false);
        }
    };

    const deleteAttempt = async (attemptId: string) => {
        if (!(await confirmDialog(t.mastery.deleteRecordConfirm, { destructive: true }))) return;
        try {
            await apiClient.delete(`/api/practice/record/${attemptId}`);
            await load();
        } catch {
            setMessage(t.mastery.deleteRecordFailed);
        }
    };

    const updateAttempt = async (attemptId: string, patch: ExamAttemptPatch) => {
        await apiClient.patch(`/api/practice/record/${attemptId}`, patch);
        await load();
    };

    const gradeAnswerCrops = async () => {
        if (!paper || gradingAll) return;
        const targets = paper.questions.filter((q) => q.status === "ready" && (q.answerCrops?.length ?? 0) > 0 && q.attempts.length === 0);
        if (targets.length === 0) return;
        setGradingAll(true);
        try {
            const result = await apiClient.post<ExamGradingResponse>(
                `/api/exams/${paper.id}/grade`,
                { questionIds: targets.map((q) => q.id), language },
                { timeout: 600000, recoverable: true },
            );
            if (result.failures.length === 0) {
                toast.success(t.exam.aiGradeDone.replace("{count}", String(result.graded.length)));
            } else {
                toast.info(
                    t.exam.aiGradePartial
                        .replace("{count}", String(result.graded.length))
                        .replace("{failed}", String(result.failures.length)),
                );
            }
            await load();
        } catch (error) {
            toast.error(getApiErrorMessage(error) || t.exam.aiGradeFailed);
        } finally {
            setGradingAll(false);
        }
    };

    const retryFailed = async () => {
        if (!paper || retrying) return;
        setRetrying(true);
        try {
            await apiClient.post(`/api/exams/${paper.id}/retry`, { language });
        } catch (error) {
            if (error instanceof ApiError && error.status === 409 && (error.data as { code?: string })?.code === "TASK_ALREADY_RUNNING") {
                toast.info(t.errors.TASK_ALREADY_RUNNING);
                await refreshRetryTask();
            } else {
                toast.error(getApiErrorMessage(error) || t.exam.retryFailedError);
            }
        } finally {
            setRetrying(false);
        }
        await load();
    };

    const deletePaper = async () => {
        if (!paper || deleting) return;
        if (!(await confirmDialog(t.exam.deleteConfirm, { destructive: true }))) return;
        setDeleting(true);
        try {
            await apiClient.delete(`/api/exams/${paper.id}`);
            router.push(backUrl);
        } catch (error) {
            toast.error(getApiErrorMessage(error) || t.exam.deleteFailed);
        } finally {
            setDeleting(false);
        }
    };

    const saveQuestionFigureScale = async (questionId: string, figureScale: number, figureAlign: FigureAlign) => {
        if (!paper) return;
        await apiClient.patch(`/api/exams/${paper.id}`, { questionId, figureScale, figureAlign });
        await mutatePaper((prev) =>
            prev ? { ...prev, questions: prev.questions.map((q) => (q.id === questionId ? { ...q, figureScale, figureAlign } : q)) } : prev,
        );
    };

    const saveQuestionFigureSource = async (questionId: string, figureSource: FigureSource) => {
        if (!paper) return;
        await apiClient.patch(`/api/exams/${paper.id}`, { questionId, figureSource });
        await mutatePaper((prev) =>
            prev ? { ...prev, questions: prev.questions.map((q) => (q.id === questionId ? { ...q, figureSource } : q)) } : prev,
        );
    };

    const saveUniformFigureScale = async (patch: { figureScale?: number; figureAlign?: FigureAlign }) => {
        if (!paper) return;
        await apiClient.patch(`/api/exams/${paper.id}`, patch);
        await mutatePaper((prev) =>
            prev ? { ...prev, questions: prev.questions.map((q) => ({ ...q, ...patch })) } : prev,
        );
    };

    const saveQuestionScore = async (questionId: string, score: number | null) => {
        if (!paper) return;
        await apiClient.patch(`/api/exams/${paper.id}`, { questionId, score });
        await mutatePaper((prev) =>
            prev ? { ...prev, questions: prev.questions.map((q) => (q.id === questionId ? { ...q, score } : q)) } : prev,
        );
    };

    const saveUniformScore = async (score: number | null) => {
        if (!paper) return;
        await apiClient.patch(`/api/exams/${paper.id}`, { score });
        await mutatePaper((prev) =>
            prev ? { ...prev, questions: prev.questions.map((q) => ({ ...q, score })) } : prev,
        );
    };

    const saveGroupByType = async (groupByType: boolean) => {
        if (!paper || savingGroupByType) return;
        setSavingGroupByType(true);
        try {
            await apiClient.patch(`/api/exams/${paper.id}`, { groupByType });
            await mutatePaper((prev) => (prev ? { ...prev, groupByType } : prev));
        } catch (error) {
            toast.error(getApiErrorMessage(error) || t.exam.saveGroupByTypeFailed);
        } finally {
            setSavingGroupByType(false);
        }
    };

    const startEditTitle = () => {
        if (!paper) return;
        setTitleDraft(paper.title);
        setEditingTitle(true);
    };

    const cancelEditTitle = () => {
        setEditingTitle(false);
        setTitleDraft("");
    };

    const saveTitle = async () => {
        if (!paper || savingTitle) return;
        const trimmed = titleDraft.trim();
        if (!trimmed) {
            toast.error(t.exam.titleEmpty);
            return;
        }
        if (trimmed === paper.title) {
            setEditingTitle(false);
            return;
        }
        setSavingTitle(true);
        try {
            const res = await apiClient.patch<{ title: string }>(`/api/exams/${paper.id}`, { title: trimmed });
            await mutatePaper((prev) => (prev ? { ...prev, title: res.title } : prev));
            setEditingTitle(false);
        } catch (error) {
            toast.error(getApiErrorMessage(error) || t.exam.saveTitleFailed);
        } finally {
            setSavingTitle(false);
        }
    };

    return {
        paper,
        notFound,
        backUrl,
        load,
        readyCount,
        gradedCount,
        hasFailed,
        recordable,
        figureQuestions,
        gradeableCount,
        selectedCount,
        draft,
        setDraft,
        takenAt,
        setTakenAt,
        saving,
        deleting,
        retrying,
        retryRunning,
        savingGroupByType,
        editingTitle,
        titleDraft,
        setTitleDraft,
        savingTitle,
        message,
        uniformPreview,
        setUniformPreview,
        answerUploadOpen,
        setAnswerUploadOpen,
        gradingAll,
        startRecording,
        saveResults,
        deleteAttempt,
        updateAttempt,
        gradeAnswerCrops,
        retryFailed,
        deletePaper,
        saveQuestionFigureScale,
        saveQuestionFigureSource,
        saveUniformFigureScale,
        saveQuestionScore,
        saveUniformScore,
        saveGroupByType,
        startEditTitle,
        cancelEditTitle,
        saveTitle,
    };
}
