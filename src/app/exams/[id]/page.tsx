"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { answeredDateToISOString, formatDateTime } from "@/lib/date-time";
import { ClipboardCheck, ImagePlus, Loader2, Printer, RotateCcw, Save, Sparkles, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BackButton } from "@/components/ui/back-button";
import { PageLoading } from "@/components/ui/page-loading";
import { ExamAnswerUploadDialog } from "@/components/exam/exam-answer-upload-dialog";
import { ExamFigureScaleBar } from "@/components/exam/exam-figure-scale-bar";
import { ExamStatusBadge } from "@/components/exam/exam-status-badge";
import { ExamDetailQuestions } from "./exam-detail-questions";
import { createSubQuestionResultDraft, draftToSubResultsPayload } from "@/components/sub-question-result-editor";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";
import { apiClient, ApiError } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import { useRunningTask } from "@/lib/hooks/use-running-task";
import { formatExamScore, summarizeExamScores } from "@/lib/exam/exam-score";
import { latestCrop, makeReviewDraft, needsReview } from "@/lib/exam/exam-review";
import { readReview } from "@/lib/exam/exam-review-cache";
import type { ReviewGrade } from "@/lib/exam/exam-review";
import { summarizePaperModes } from "@/lib/exam/exam-types";
import type { FigureAlign, FigureSource } from "@/lib/figure-scale";
import type { ExamAttemptPatch } from "@/components/exam/exam-attempt-list";
import type { ExamResultDraft, SubQuestionResultDraft } from "@/components/sub-question-result-editor";
import type { ExamGradingResponse, ExamPaperDetail } from "@/types/api";
import { confirmDialog, toast } from "@/lib/feedback";

const POLL_INTERVAL_MS = 3000;

export default function ExamDetailPage() {
    const { timeZone } = useTimeZone();
    const params = useParams();
    const router = useRouter();
    const { t, language } = useLanguage();
    const { data: session } = useSession();
    // 管理员视角不受学生端折叠设置限制
    const isAdmin = session?.user?.role === "admin";
    const paperId = params.id as string;
    const [paper, setPaper] = useState<ExamPaperDetail | null>(null);
    usePageTitle(t.exam.title, paper?.title);
    const [notFound, setNotFound] = useState(false);
    // 录入模式下各题的待保存结果；null 表示未在录入。多小问题目保存逐问草稿
    const [draft, setDraft] = useState<Record<string, ExamResultDraft> | null>(null);
    const [takenAt, setTakenAt] = useState(formatDateTime(new Date(), "yyyy-MM-dd", timeZone));
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [retrying, setRetrying] = useState(false);
    const [savingGroupByType, setSavingGroupByType] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [uniformPreview, setUniformPreview] = useState<{ scale: number | null; align: FigureAlign | null }>({ scale: null, align: null });
    const [answerUploadOpen, setAnswerUploadOpen] = useState(false);
    const [gradingAll, setGradingAll] = useState(false);

    // 重试失败题目：同一试卷同一时刻只允许一个生成任务；刷新后若任务仍在进行，禁用按钮
    const retryTarget = `exam-paper:${paperId}:generate`;
    const { running: retryRunning, refresh: refreshRetryTask } = useRunningTask(retryTarget);

    const load = useCallback(async () => {
        try {
            const next = await apiClient.get<ExamPaperDetail>(`/api/exams/${paperId}`);
            setPaper(next);
            setDraft(prev => prev && Object.fromEntries(Object.entries(prev).filter(([id, entry]) =>
                !entry.cropId || next.questions.some(q => q.id === id && latestCrop(q)?.id === entry.cropId))));
            return next;
        } catch {
            setNotFound(true);
        }
    }, [paperId]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入页面或条件变化时加载，请求前后更新加载状态和结果
        load();
    }, [load]);

    // 生成中时轮询进度
    useEffect(() => {
        if (paper?.status !== "generating") return;
        const timer = setTimeout(load, POLL_INTERVAL_MS);
        return () => clearTimeout(timer);
    }, [paper, load]);

    if (notFound) return <div className="p-8 text-center">{t.exam.notFound}</div>;
    if (!paper) return <PageLoading label={t.common.loading} />;

    const readyCount = paper.questions.filter((question) => question.status === "ready").length;
    // 批改进度只计已生成的题；失败题无法录入结果，不算在分母里
    const gradedCount = paper.questions.filter((question) => question.status === "ready" && question.attempts.length > 0).length;
    const hasFailed = paper.questions.some((question) => question.status === "failed");
    const recordable = paper.questions.filter((question) => question.status === "ready" && question.errorItemId);
    const figureQuestions = paper.questions.filter((question) => question.status === "ready" && Boolean(question.figureSvg || question.figureImage));
    const gradeable = recordable.filter(q => needsReview(q, paper.resultsRecordedAt));
    // 进入复核模式不能把已保存题目重新加入队列。漏判的小问由人工复核或单题重试。
    const pending = gradeable.filter(q => draft?.[q.id]?.cropId !== latestCrop(q)?.id);

    const isDraftSelected = (question: typeof recordable[number]) => {
        const entry = draft?.[question.id];
        if (!entry) return false;
        if ((question.subQuestions?.length ?? 0) > 0) {
            return draftToSubResultsPayload(entry.subResults ?? createSubQuestionResultDraft(question.subQuestions ?? [])) !== null;
        }
        return Boolean(entry.result);
    };
    const selectedCount = draft ? recordable.filter(isDraftSelected).length : 0;

    // 每次录入都是新的一次作答，从空白开始
    const startRecording = () => {
        setMessage(null);
        setDraft({});
        setTakenAt(formatDateTime(new Date(), "yyyy-MM-dd", timeZone));
    };

    const saveResults = async () => {
        if (!draft || selectedCount === 0) return;
        setSaving(true);
        setMessage(null);
        try {
            await apiClient.post(`/api/exams/${paper.id}/results`, {
                takenAt: answeredDateToISOString(takenAt, timeZone),
                results: recordable
                    .filter(isDraftSelected)
                    .map((question) => {
                        const entry = draft[question.id];
                        const metadata = { cropId: entry.cropId, comment: entry.comment, score: entry.score };
                        if ((question.subQuestions?.length ?? 0) > 0) {
                            return {
                                questionId: question.id,
                                ...metadata,
                                subResults: draftToSubResultsPayload(entry.subResults ?? createSubQuestionResultDraft(question.subQuestions ?? [])),
                            };
                        }
                        return { ...metadata, questionId: question.id, result: entry.result ?? null };
                    }),
            });
            setDraft(null);
            setMessage(t.exam.resultsSaved);
            await load();
        } catch (error) {
            if (error instanceof ApiError && error.status === 409) {
                await load();
                toast.error(t.exam.photoChanged);
            } else setMessage(t.exam.resultsSaveFailed);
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

    /** 人工修正某次作答判定；保存后刷新详情，掌握概率由后台重新评估 */
    const updateAttempt = async (attemptId: string, patch: ExamAttemptPatch) => {
        await apiClient.patch(`/api/practice/record/${attemptId}`, patch);
        await load();
    };

    const gradeAnswerCrops = async (targets = pending, forceSingle = false) => {
        if (gradingAll || saving || !targets.length) return;
        setGradingAll(true);
        try {
            const grades: ReviewGrade[] = [];
            const questionIds: string[] = [];
            for (const q of targets) {
                const crop = latestCrop(q);
                const cached = !forceSingle && readReview(crop?.aiReview);
                if (cached && crop) grades.push({ ...cached, questionId: q.id, cropId: crop.id });
                else questionIds.push(q.id);
            }
            if (questionIds.length) {
                const result = await apiClient.post<Pick<ExamGradingResponse, "failures"> & { graded: ReviewGrade[] }>(
                    `/api/exams/${paper.id}/grade`, {
                        preview: true, questionIds, language, forceSingle,
                    }, { timeout: 600000, recoverable: true });
                grades.push(...result.graded);
            }
            const changes: Record<string, ExamResultDraft> = {};
            for (const grade of grades) {
                const question = targets.find(q => q.id === grade.questionId);
                if (question && grade.cropId && latestCrop(question)?.id === grade.cropId) {
                    changes[question.id] = makeReviewDraft(question, grade);
                }
            }
            const entries = Object.values(changes);
            const count = entries.filter(entry => !entry.subResults?.some(part => !part.result)).length;
            if (entries.length) {
                setPaper(prev => prev && ({ ...prev, questions: prev.questions.map(q => {
                    const grade = grades.find(item => item.questionId === q.id);
                    if (!grade || !changes[q.id]) return q;
                    return { ...q, answerCrops: q.answerCrops?.map(crop => crop.id === grade.cropId
                        ? { ...crop, aiReview: JSON.stringify({ ...grade, confirmed: false }) } : crop) };
                }) }));
                if (!draft) setTakenAt(formatDateTime(new Date(), "yyyy-MM-dd", timeZone));
                setDraft(prev => ({ ...prev, ...changes }));
            }
            if (count === targets.length) toast.success(t.exam.aiGradeDone.replace("{count}", String(count)));
            else toast.info(t.exam.aiGradePartial.replace("{count}", String(count))
                .replace("{failed}", String(targets.length - count)));
        } catch (error) {
            toast.error(getApiErrorMessage(error) || t.exam.aiGradeFailed);
        } finally {
            setGradingAll(false);
        }
    };

    // 已经开始 AI 复核后，补拍或重框只重判此次更换的切图，保留其他题的人工修改。
    const refreshPhotos = async () => {
        const next = await load();
        if (!next || !draft || !Object.values(draft).some(entry => entry.cropId)) return;
        const changed = next.questions.filter(q => {
            const previous = paper.questions.find(old => old.id === q.id);
            return q.status === "ready" && q.errorItemId && latestCrop(q)
                && (!previous || latestCrop(previous)?.id !== latestCrop(q)?.id);
        });
        await gradeAnswerCrops(changed);
    };

    const retryFailed = async () => {
        if (retrying) return;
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
        if (deleting) return;
        if (!(await confirmDialog(t.exam.deleteConfirm, { destructive: true }))) return;
        setDeleting(true);
        try {
            await apiClient.delete(`/api/exams/${paper.id}`);
            router.push("/exams");
        } catch (error) {
            toast.error(getApiErrorMessage(error) || t.exam.deleteFailed);
        } finally {
            setDeleting(false);
        }
    };

    const saveQuestionFigureScale = async (questionId: string, figureScale: number, figureAlign: FigureAlign) => {
        await apiClient.patch(`/api/exams/${paper.id}`, { questionId, figureScale, figureAlign });
        setPaper((prev) => (prev ? {
            ...prev,
            questions: prev.questions.map((question) => (question.id === questionId ? { ...question, figureScale, figureAlign } : question)),
        } : prev));
    };

    const saveQuestionFigureSource = async (questionId: string, figureSource: FigureSource) => {
        await apiClient.patch(`/api/exams/${paper.id}`, { questionId, figureSource });
        setPaper((prev) => (prev ? {
            ...prev,
            questions: prev.questions.map((question) => (question.id === questionId ? { ...question, figureSource } : question)),
        } : prev));
    };

    const saveUniformFigureScale = async (patch: { figureScale?: number; figureAlign?: FigureAlign }) => {
        await apiClient.patch(`/api/exams/${paper.id}`, patch);
        setPaper((prev) => (prev ? {
            ...prev,
            questions: prev.questions.map((question) => ({ ...question, ...patch })),
        } : prev));
    };

    const saveQuestionScore = async (questionId: string, score: number | null) => {
        await apiClient.patch(`/api/exams/${paper.id}`, { questionId, score });
        setPaper((prev) => (prev ? {
            ...prev,
            questions: prev.questions.map((question) => (question.id === questionId ? { ...question, score } : question)),
        } : prev));
    };

    const saveUniformScore = async (score: number | null) => {
        await apiClient.patch(`/api/exams/${paper.id}`, { score });
        setPaper((prev) => (prev ? {
            ...prev,
            questions: prev.questions.map((question) => ({ ...question, score })),
        } : prev));
    };

    const saveGroupByType = async (groupByType: boolean) => {
        if (savingGroupByType) return;
        setSavingGroupByType(true);
        try {
            await apiClient.patch(`/api/exams/${paper.id}`, { groupByType });
            setPaper((prev) => (prev ? { ...prev, groupByType } : prev));
        } catch (error) {
            toast.error(getApiErrorMessage(error) || t.exam.saveGroupByTypeFailed);
        } finally {
            setSavingGroupByType(false);
        }
    };

    const readyScoreSummary = summarizeExamScores(
        paper.questions.filter((question) => question.status === "ready").map((question) => question.score ?? null)
    );

    return (
        <main className="mx-auto min-h-screen max-w-6xl px-4 py-6 md:px-8 md:py-8">
            <div className="space-y-6 pb-24">
                <div className="flex items-start gap-3">
                    <BackButton fallbackUrl="/exams" className="-ml-2 shrink-0" />
                    <div className="flex-1 min-w-0 space-y-2">
                        <h1 className="text-xl sm:text-2xl font-bold tracking-tight break-words">{paper.title}</h1>
                        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                            <ExamStatusBadge status={paper.status} gradedCount={gradedCount} totalCount={readyCount} />
                            {(() => {
                                const modeSummary = summarizePaperModes(paper.questions, paper.mode);
                                if (modeSummary.isMixed) {
                                    return (
                                        <Badge variant="secondary">
                                            {t.exam.modeMixedSummary
                                                .replace("{original}", String(modeSummary.originalCount))
                                                .replace("{generate}", String(modeSummary.generateCount))}
                                        </Badge>
                                    );
                                }
                                if (modeSummary.originalCount > 0) {
                                    return <Badge variant="secondary">{t.exam.modes.original}</Badge>;
                                }
                                return null;
                            })()}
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
                        <Link href={`/exams/${paper.id}/print`}>
                            <Button variant="outline" size="sm">
                                <Printer className="mr-2 h-4 w-4" />
                                {t.exam.print}
                            </Button>
                        </Link>
                    )}
                    {readyCount > 0 && (
                        <Button variant="outline" size="sm" disabled={saving || gradingAll} onClick={() => setAnswerUploadOpen(true)}>
                            <ImagePlus className="mr-2 h-4 w-4" />
                            {t.exam.answerUpload.entry}
                        </Button>
                    )}
                    {(gradeable.length > 0 || (draft && recordable.some(q => latestCrop(q)))) && (
                        <Button variant="outline" size="sm" onClick={() => void gradeAnswerCrops()} disabled={gradingAll || saving || !pending.length}>
                            {gradingAll ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                            {gradingAll ? t.exam.aiGrading : t.exam.aiGradeAll}
                        </Button>
                    )}
                    {!draft && recordable.length > 0 && (
                        <Button size="sm" disabled={gradingAll} onClick={startRecording}>
                            <ClipboardCheck className="mr-2 h-4 w-4" />
                            {t.exam.recordResults}
                        </Button>
                    )}
                    {hasFailed && paper.status !== "generating" && (
                        <Button variant="outline" size="sm" onClick={retryFailed} disabled={!!retryRunning || retrying}>
                            {retryRunning || retrying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-2 h-4 w-4" />}
                            {retryRunning || retrying ? t.exam.questionPending : t.exam.retryFailed}
                        </Button>
                    )}
                    <Button variant="ghost" size="sm" onClick={deletePaper} disabled={deleting} className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 sm:ml-auto">
                        {deleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                        {t.exam.delete}
                    </Button>
                </div>

                {paper.questions.length < paper.requestedCount && (
                    <p className="rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3 text-sm text-amber-800 dark:text-amber-200">
                        {t.exam.fewerThanRequested.replaceAll("{actual}", String(paper.questions.length))}
                    </p>
                )}
                {message && <p className="rounded-md border p-3 text-sm">{message}</p>}

                {draft && (
                    <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                            <label htmlFor="exam-taken-at" className="text-sm font-medium">{t.exam.takenAt}</label>
                            <Input id="exam-taken-at" type="date" value={takenAt} onChange={(e) => setTakenAt(e.target.value)} className="sm:w-48" />
                        </div>
                        <p className="text-xs text-muted-foreground">{t.exam.recordHint}</p>
                    </div>
                )}

                {figureQuestions.length > 0 && (
                    <ExamFigureScaleBar
                        scales={figureQuestions.map((question) => question.figureScale)}
                        aligns={figureQuestions.map((question) => question.figureAlign)}
                        onPreviewChange={setUniformPreview}
                        onSave={saveUniformFigureScale}
                    />
                )}

                <ExamDetailQuestions
                    paperId={paper.id}
                    paperMode={paper.mode}
                    paperDifficulty={paper.difficulty}
                    groupByType={paper.groupByType}
                    groupByTypeSaving={savingGroupByType}
                    defaultShowAnswer={isAdmin}
                    questions={paper.questions}
                    draft={draft}
                    onResultChange={(questionId, result) => setDraft(prev => {
                        if (!prev || prev[questionId]?.result === result) return prev;
                        return { ...prev, [questionId]: { ...prev[questionId], result, score: undefined } };
                    })}
                    onSubResultChange={(questionId, value: SubQuestionResultDraft[]) => setDraft((prev) => (prev ? { ...prev, [questionId]: { ...prev[questionId], subResults: value } } : prev))}
                    onDeleteAttempt={deleteAttempt}
                    onUpdateAttempt={updateAttempt}
                    onGrade={id => void gradeAnswerCrops(recordable.filter(q => q.id === id), true)}
                    grading={gradingAll || saving}
                    onRegenerated={load}
                    uniformPreview={uniformPreview}
                    onSaveFigureScale={saveQuestionFigureScale}
                    onSaveFigureSource={saveQuestionFigureSource}
                    onSaveScore={saveQuestionScore}
                    onSaveUniformScore={saveUniformScore}
                    onSaveGroupByType={saveGroupByType}
                />

                {draft && (
                    <div className="fixed inset-x-0 bottom-16 z-30 border-t bg-background/95 p-3 backdrop-blur md:bottom-0">
                        <div className="max-w-4xl mx-auto flex items-center justify-end gap-2">
                            {selectedCount === 0 && <span className="mr-auto text-xs text-muted-foreground">{t.exam.noResultSelected}</span>}
                            <Button variant="outline" onClick={() => setDraft(null)} disabled={saving || gradingAll || answerUploadOpen}>{t.exam.cancel}</Button>
                            <Button onClick={saveResults} disabled={saving || gradingAll || answerUploadOpen || !takenAt || selectedCount === 0}>
                                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                                {t.exam.saveResults}
                            </Button>
                        </div>
                    </div>
                )}

                <ExamAnswerUploadDialog
                    paper={paper}
                    grading={gradingAll}
                    open={answerUploadOpen}
                    onClose={() => setAnswerUploadOpen(false)}
                    onChanged={refreshPhotos}
                />
            </div>
        </main>
    );
}
