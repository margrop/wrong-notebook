"use client";

import dynamic from "next/dynamic";
import { useParams, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BackButton } from "@/components/ui/back-button";
import { PageLoading } from "@/components/ui/page-loading";
import { ExamFigureScaleBar } from "@/components/exam/exam-figure-scale-bar";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";
import type { SubQuestionResultDraft } from "@/components/sub-question-result-editor";
import { ExamDetailQuestions } from "./exam-detail-questions";
import { ExamDetailHeader } from "./exam-detail-header";
import { useExamDetail } from "./use-exam-detail";

const ExamAnswerUploadDialog = dynamic(
    () => import("@/components/exam/exam-answer-upload-dialog").then((m) => m.ExamAnswerUploadDialog),
    { ssr: false },
);

export default function ExamDetailPage() {
    const params = useParams();
    const searchParams = useSearchParams();
    const returnTo = searchParams.get("returnTo");
    const { t } = useLanguage();
    const { data: session } = useSession();
    const isAdmin = session?.user?.role === "admin";
    const paperId = params.id as string;

    const detail = useExamDetail(paperId, returnTo);
    usePageTitle(t.exam.title, detail.paper?.title);

    if (detail.notFound) {
        return (
            <div className="mx-auto flex max-w-xl flex-col items-center gap-4 p-8 text-center">
                <p>{t.exam.notFound}</p>
                <BackButton fallbackUrl={detail.backUrl} />
            </div>
        );
    }
    if (!detail.paper) return <PageLoading label={t.common.loading} />;

    const { paper } = detail;

    return (
        <main className="mx-auto min-h-screen max-w-6xl px-4 py-6 md:px-8 md:py-8">
            <div className="space-y-6 pb-24">
                <ExamDetailHeader
                    paper={paper}
                    backUrl={detail.backUrl}
                    returnTo={returnTo}
                    readyCount={detail.readyCount}
                    gradedCount={detail.gradedCount}
                    gradeableCount={detail.gradeableCount}
                    recordableCount={detail.recordable.length}
                    hasFailed={detail.hasFailed}
                    isRecording={detail.draft !== null}
                    editingTitle={detail.editingTitle}
                    titleDraft={detail.titleDraft}
                    savingTitle={detail.savingTitle}
                    gradingAll={detail.gradingAll}
                    retrying={detail.retrying}
                    retryRunning={Boolean(detail.retryRunning)}
                    deleting={detail.deleting}
                    onTitleDraftChange={detail.setTitleDraft}
                    onStartEditTitle={detail.startEditTitle}
                    onCancelEditTitle={detail.cancelEditTitle}
                    onSaveTitle={() => void detail.saveTitle()}
                    onOpenAnswerUpload={() => detail.setAnswerUploadOpen(true)}
                    onGradeAll={() => void detail.gradeAnswerCrops()}
                    onStartRecording={detail.startRecording}
                    onRetryFailed={() => void detail.retryFailed()}
                    onDeletePaper={() => void detail.deletePaper()}
                />

                {paper.questions.length < paper.requestedCount && (
                    <p className="rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3 text-sm text-amber-800 dark:text-amber-200">
                        {t.exam.fewerThanRequested.replaceAll("{actual}", String(paper.questions.length))}
                    </p>
                )}
                {detail.message && <p className="rounded-md border p-3 text-sm">{detail.message}</p>}

                {detail.draft && (
                    <div className="space-y-2 rounded-md border bg-muted/30 p-3">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                            <label htmlFor="exam-taken-at" className="text-sm font-medium">{t.exam.takenAt}</label>
                            <Input
                                id="exam-taken-at"
                                type="date"
                                value={detail.takenAt}
                                onChange={(e) => detail.setTakenAt(e.target.value)}
                                className="sm:w-48"
                            />
                        </div>
                        <p className="text-xs text-muted-foreground">{t.exam.recordHint}</p>
                    </div>
                )}

                {detail.figureQuestions.length > 0 && (
                    <ExamFigureScaleBar
                        scales={detail.figureQuestions.map((q) => q.figureScale)}
                        aligns={detail.figureQuestions.map((q) => q.figureAlign)}
                        onPreviewChange={detail.setUniformPreview}
                        onSave={detail.saveUniformFigureScale}
                    />
                )}

                <ExamDetailQuestions
                    paperId={paper.id}
                    paperMode={paper.mode}
                    paperDifficulty={paper.difficulty}
                    groupByType={paper.groupByType}
                    groupByTypeSaving={detail.savingGroupByType}
                    defaultShowAnswer={isAdmin}
                    questions={paper.questions}
                    draft={detail.draft}
                    onResultChange={(questionId, result) =>
                        detail.setDraft((prev) => (prev ? { ...prev, [questionId]: { ...prev[questionId], result } } : prev))
                    }
                    onSubResultChange={(questionId, value: SubQuestionResultDraft[]) =>
                        detail.setDraft((prev) => (prev ? { ...prev, [questionId]: { ...prev[questionId], subResults: value } } : prev))
                    }
                    onDeleteAttempt={detail.deleteAttempt}
                    onUpdateAttempt={detail.updateAttempt}
                    onRegenerated={detail.load}
                    uniformPreview={detail.uniformPreview}
                    onSaveFigureScale={detail.saveQuestionFigureScale}
                    onSaveFigureSource={detail.saveQuestionFigureSource}
                    onSaveScore={detail.saveQuestionScore}
                    onSaveUniformScore={detail.saveUniformScore}
                    onSaveGroupByType={detail.saveGroupByType}
                    canRecord={detail.recordable.length > 0}
                    isSaving={detail.saving}
                    selectedCount={detail.selectedCount}
                    canSave={!detail.saving && Boolean(detail.takenAt) && detail.selectedCount > 0}
                    onStartRecording={detail.startRecording}
                    onSaveResults={() => void detail.saveResults()}
                    onCancelRecording={() => detail.setDraft(null)}
                />

                {detail.draft && (
                    <div className="fixed inset-x-0 bottom-16 z-30 border-t bg-background/95 p-3 backdrop-blur md:bottom-0 lg:hidden">
                        <div className="max-w-4xl mx-auto flex items-center justify-end gap-2">
                            {detail.selectedCount === 0 && (
                                <span className="mr-auto text-xs text-muted-foreground">{t.exam.noResultSelected}</span>
                            )}
                            <Button variant="outline" onClick={() => detail.setDraft(null)} disabled={detail.saving}>
                                {t.exam.cancel}
                            </Button>
                            <Button
                                onClick={() => void detail.saveResults()}
                                disabled={detail.saving || !detail.takenAt || detail.selectedCount === 0}
                            >
                                {detail.saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                                {t.exam.saveResults}
                            </Button>
                        </div>
                    </div>
                )}

                <ExamAnswerUploadDialog
                    paper={paper}
                    open={detail.answerUploadOpen}
                    onClose={() => detail.setAnswerUploadOpen(false)}
                    onChanged={detail.load}
                />
            </div>
        </main>
    );
}
