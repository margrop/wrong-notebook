"use client";

import { useState, Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Camera, CheckCircle2, ChevronDown, ChevronUp, FileUp, Loader2, PenLine, Sparkles } from "lucide-react";
import Link from "next/link";
import { AdminHomeView } from "@/components/admin/admin-home-view";
import { BatchImportPanel } from "@/components/batch-import-panel";
import { CorrectionEditor } from "@/components/correction-editor";
import { DirectTextEditor } from "@/components/direct-text-editor";
import { FileImportPanel } from "@/components/file-import/file-import-panel";
import { HomeHero } from "@/components/home-hero";
import { ImportCropper } from "@/components/import-cropper";
import { ImportResultBanner } from "@/components/import-result-banner";
import { NotebookSelector } from "@/components/notebook-selector";
import { PendingImportTask } from "@/components/import-tasks/pending-import-task";
import { QuestionPartsBar } from "@/components/question-parts-bar";
import { QuestionSaveError } from "@/components/question-save-error";
import { TextInputZone } from "@/components/text-input-zone";
import { UploadZone } from "@/components/upload-zone";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageLoading } from "@/components/ui/page-loading";
import { ProgressFeedback } from "@/components/ui/progress-feedback";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useAdminViewAs } from "@/contexts/AdminViewAsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useNavigationPreferences } from "@/contexts/NavigationPreferencesContext";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { usePageTitle } from "@/lib/page-title";
import { useMobileViewport } from "@/lib/hooks/use-mobile-viewport";
import { useQuestionImport } from "@/lib/hooks/use-question-import";
import { useStoredChoice } from "@/lib/hooks/use-stored-choice";
import { HOME_INPUT_MODES, INPUT_MODE_STORAGE_KEY } from "@/lib/ui-preferences";
import type { HomeInputMode } from "@/lib/ui-preferences";
import type { Notebook, PaginatedResponse } from "@/types/api";

/** 直接录入（不经 AI）提交的内容 */
interface DirectEntry {
    questionText: string;
    answerText: string;
    analysis: string;
    wrongAnswerText: string;
    mistakeAnalysis: string;
    mistakeStatus: string;
    knowledgePoints: string[];
    subjectId: string;
    gradeSemester?: string;
    paperLevel?: string;
}

function HomeContent() {
    const { t } = useLanguage();
    const { data: session, status: sessionStatus } = useSession();
    const { viewingAs } = useAdminViewAs();
    const { adminOwnNotebookEnabled } = useNavigationPreferences();
    const isOwnAdminAccount = session?.user?.role === "admin" && !viewingAs;
    const waitingAdminPref = sessionStatus === "loading" || (isOwnAdminAccount && adminOwnNotebookEnabled === undefined);
    const showAdminHome = isOwnAdminAccount && adminOwnNotebookEnabled === false;
    usePageTitle(showAdminHome ? t.home.adminTitle : t.pageTitle.home);
    const isMobile = useMobileViewport();
    const searchParams = useSearchParams();
    const initialNotebookId = searchParams.get("notebook");
    const [notebooks, setNotebooks] = useState<Notebook[]>([]);
    const [dueCount, setDueCount] = useState<number | null>(null);
    // 记住上次的录入方式；手机端与电脑端展示相同的录入入口（首次默认拍照）
    const [inputMode, setInputMode] = useStoredChoice<HomeInputMode>(INPUT_MODE_STORAGE_KEY, HOME_INPUT_MODES, "image");
    const activeInputMode: HomeInputMode = inputMode;
    // 拍照录入的错题来源，随任务保存
    const [photoSource, setPhotoSource] = useState("");
    // 拍照与文字录入的目标错题本；空值表示按学科自动归档，URL 带 notebook 时预选
    const [targetNotebookId, setTargetNotebookId] = useState<string | null>(initialNotebookId);
    const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);
    const targetNotebook = targetNotebookId ? notebooks.find(n => n.id === targetNotebookId) : undefined;

    const flow = useQuestionImport({
        logPrefix: '[Home]',
        analyzeSubjectId: targetNotebookId,
        importSubjectId: targetNotebookId,
        textNotebook: targetNotebook && { id: targetNotebook.id, name: targetNotebook.name },
        source: photoSource.trim() || null,
        silentOnSuccess: isMobile,
    });

    useEffect(() => {
        if (waitingAdminPref || showAdminHome) return;
        // Fetch notebooks for auto-selection
        apiClient.get<Notebook[]>("/api/notebooks")
            .then(data => setNotebooks(data))
            .catch(err => frontendLogger.error('[Home]', 'Failed to fetch notebooks', { error: err }));
        apiClient.get<PaginatedResponse<unknown>>("/api/review/due?countOnly=true")
            .then(data => setDueCount(data.total))
            .catch(err => frontendLogger.error('[Home]', 'Failed to fetch due reviews', { error: err }));
    }, [showAdminHome, waitingAdminPref]);

    const handleDirectSave = async (data: DirectEntry): Promise<void> => {
        flow.setAnalysisStep('saving');
        await flow.saveQuestion({
            ...data,
            wrongAnswerText: data.wrongAnswerText || null,
            mistakeAnalysis: data.mistakeAnalysis || null,
            mistakeStatus: data.mistakeStatus || "unknown",
            originalImageUrl: "",
        });
        flow.setAnalysisStep('idle');
    };

    if (waitingAdminPref) {
        return <PageLoading />;
    }

    if (showAdminHome) {
        return <AdminHomeView />;
    }

    const totalItems = notebooks.reduce((sum, n) => sum + (n._count?.errorItems || 0), 0);
    const inputModes = [
        { value: "image" as const, icon: Camera, label: t.app?.uploadImage || "Take Photo" },
        { value: "text" as const, icon: Sparkles, label: t.app?.manualInput || "Manual Input" },
        { value: "file" as const, icon: FileUp, label: t.app?.fileImport || "Import File" },
        { value: "direct" as const, icon: PenLine, label: t.app?.directInput || "Manual Entry" },
    ];

    return (
        <main className="min-h-screen">
            <ProgressFeedback status={flow.analysisStep} completed={flow.completedStages} onCancel={flow.cancelAnalysis} />

            <div className={`mx-auto space-y-6 px-4 py-6 md:px-8 md:py-8 ${flow.step === "review" ? "max-w-6xl" : "max-w-4xl"}`}>
                <QuestionSaveError message={flow.saveError} onDismiss={flow.dismissSaveError} />
                {flow.step === "upload" && (
                    <>
                        {!isMobile && (
                            <HomeHero
                                notebookCount={notebooks.length}
                                itemCount={totalItems}
                                dueCount={dueCount}
                                targetNotebook={targetNotebook?.name}
                                notebooks={notebooks}
                            />
                        )}

                        <div className="space-y-4">
                            <SegmentedControl options={inputModes} value={inputMode} onChange={setInputMode} />

                            {flow.showPendingTaskCard && flow.pendingTask && (
                                <PendingImportTask task={flow.pendingTask} onRefresh={flow.refreshPendingTask} onDismiss={flow.dismissPendingTask} />
                            )}

                            {flow.lastImported && (
                                <ImportResultBanner imported={flow.lastImported} onDismiss={flow.dismissImported} />
                            )}

                            {isMobile ? (
                                (activeInputMode === "image" || activeInputMode === "text") && (
                                <div className="flex flex-col items-center gap-3" data-testid="mobile-archive-options">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        className="rounded-full text-xs"
                                        onClick={() => setMobileOptionsOpen((open) => !open)}
                                    >
                                        <span>{targetNotebook ? targetNotebook.name : t.upload.mobileAutoArchive}</span>
                                        {mobileOptionsOpen ? <ChevronUp className="ml-1 h-3.5 w-3.5" /> : <ChevronDown className="ml-1 h-3.5 w-3.5" />}
                                    </Button>
                                    {mobileOptionsOpen && (
                                        <div className="w-full max-w-sm space-y-3 rounded-xl border bg-card p-3">
                                            <div className="space-y-1.5" data-testid="home-target-notebook">
                                                <Label>{t.notebooks?.selector?.targetLabel || "Target notebook"}</Label>
                                                <NotebookSelector
                                                    value={targetNotebookId ?? "auto"}
                                                    onChange={(value) => setTargetNotebookId(value === "auto" ? null : value)}
                                                    allowAuto
                                                    className="w-full"
                                                />
                                            </div>
                                            {activeInputMode === "image" && (
                                                <div className="space-y-1.5">
                                                    <Label htmlFor="mobile-photo-source">{t.upload.sourceLabel || "Question source"}</Label>
                                                    <Input
                                                        id="mobile-photo-source"
                                                        value={photoSource}
                                                        onChange={(event) => setPhotoSource(event.target.value)}
                                                        placeholder={t.upload.sourcePlaceholder || "e.g. Midterm exam (optional)"}
                                                        maxLength={200}
                                                        disabled={flow.isBusy}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                                )
                            ) : (activeInputMode === "image" || activeInputMode === "text") && (
                                <div className="space-y-2" data-testid="home-target-notebook">
                                    <Label>{t.notebooks?.selector?.targetLabel || "Target notebook"}</Label>
                                    <NotebookSelector
                                        value={targetNotebookId ?? "auto"}
                                        onChange={(value) => setTargetNotebookId(value === "auto" ? null : value)}
                                        allowAuto
                                        className="w-full sm:w-64"
                                    />
                                </div>
                            )}

                            {flow.batchImages ? (
                                <BatchImportPanel
                                    images={flow.batchImages}
                                    subjectId={targetNotebookId}
                                    source={photoSource}
                                    onClose={flow.closeBatch}
                                />
                            ) : activeInputMode === "image" ? (
                                <>
                                    {flow.parts.length > 0 && (
                                        <QuestionPartsBar
                                            {...flow.partControls}
                                            busy={flow.isBusy}
                                            onFinish={() => void flow.finishParts()}
                                            onDiscard={flow.discardParts}
                                        />
                                    )}
                                    <UploadZone
                                        onImageSelect={flow.selectImage}
                                        onImagesSelect={flow.selectImages}
                                        isAnalyzing={flow.isBusy}
                                        source={photoSource}
                                        onSourceChange={isMobile ? undefined : setPhotoSource}
                                        mobileCaptureOnly={isMobile}
                                        confirmBeforeImport={flow.confirmBeforeImport}
                                    />
                                    {isMobile && flow.pendingTask && !flow.showPendingTaskCard && (
                                        <div
                                            data-testid="mobile-silent-task-bar"
                                            className="flex items-center justify-between gap-2 rounded-lg border bg-card/80 px-3 py-2 text-xs text-muted-foreground"
                                        >
                                            <span className="flex min-w-0 items-center gap-1.5 truncate">
                                                {flow.pendingTask.status === "saved" ? (
                                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                                ) : (
                                                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                                                )}
                                                <span className="truncate">
                                                    {flow.pendingTask.status === "saved"
                                                        ? t.upload.mobileSilentDone
                                                        : t.upload.mobileSilentRecognizing}
                                                </span>
                                            </span>
                                            <Link
                                                href="/import-tasks"
                                                className="shrink-0 font-medium text-primary hover:underline"
                                            >
                                                {t.upload.mobileViewProgress}
                                            </Link>
                                        </div>
                                    )}
                                </>
                            ) : activeInputMode === "text" ? (
                                <TextInputZone
                                    onSubmit={flow.submitText}
                                    isAnalyzing={flow.isBusy}
                                    defaultNotebookName={targetNotebook?.name}
                                    onCreateBatch={flow.createTextBatch}
                                    creatingBatch={flow.creatingBatch}
                                    onSwitchToFileImport={() => setInputMode("file")}
                                />
                            ) : activeInputMode === "file" ? (
                                <FileImportPanel defaultNotebookId={targetNotebookId || undefined} />
                            ) : (
                                <DirectTextEditor
                                    onSubmit={handleDirectSave}
                                    defaultNotebookId={targetNotebookId || undefined}
                                    defaultNotebookName={targetNotebook?.name}
                                    isSaving={flow.analysisStep === 'saving'}
                                />
                            )}
                        </div>
                    </>
                )}

                <ImportCropper flow={flow} />

                {flow.step === "review" && flow.parsedData && (
                    <CorrectionEditor
                        initialData={flow.parsedData}
                        onSave={flow.saveReviewed}
                        onCancel={flow.cancelReview}
                        imagePreview={flow.currentImage}
                        initialSubjectId={targetNotebookId || undefined}
                        aiTimeout={flow.aiTimeout}
                    />
                )}
            </div>
        </main>
    );
}

export default function Home() {
    return (
        <Suspense fallback={<PageLoading />}>
            <HomeContent />
        </Suspense>
    );
}
