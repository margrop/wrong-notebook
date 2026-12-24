"use client";

import { useState, useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Loader2, RefreshCw, Save } from "lucide-react";
import { GeogebraDraft } from "@/components/correction-editor/geogebra-draft";
import { MetaFields } from "@/components/correction-editor/meta-fields";
import { MistakeFields } from "@/components/correction-editor/mistake-fields";
import { PreviewPanel } from "@/components/correction-editor/preview-panel";
import { MarkdownEditor } from "@/components/markdown-editor";
import { PinyinToolbar } from "@/components/pinyin-toolbar";
import { TagInput } from "@/components/tag-input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { apiClient } from "@/lib/api-client";
import { getDefaultPaperLevelKey } from "@/lib/constants/paper-level";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { getFixedQuestionGrade } from "@/lib/question/question-grade";
import { inferSubjectFromName } from "@/lib/tags/knowledge-tags";
import { normalizeMistakeStatusForSave } from "@/lib/question/mistake-status";
import { usePaperGroups } from "@/lib/hooks/use-paper-groups";
import { getReanswerErrorMessage } from "@/lib/question/reanswer-error";
import { buildReanswerRequestBody } from "@/lib/question/reanswer-request";
import { cn } from "@/lib/utils";
import type { CorrectionDraft, UpdateDraft } from "@/components/correction-editor/types";
import type { ReanswerQuestionResult } from "@/lib/ai/types";
import type { Notebook, UserProfile } from "@/types/api";

interface CorrectionEditorProps {
    initialData: CorrectionDraft;
    onSave: (data: CorrectionDraft) => Promise<void>;
    /** 连续校对场景：保存后直接进入下一道待校对题目 */
    onSaveAndNext?: (data: CorrectionDraft) => Promise<void>;
    onCancel: () => void;
    /** 放弃（删除）这道待校对的题；提供时显示放弃入口 */
    onDiscard?: () => void;
    imagePreview?: string | null;
    initialSubjectId?: string;
    aiTimeout?: number;
    /** 配图工具区：按当前草稿渲染在预览区配图下方；未传时校对页行为不变 */
    figureTools?: (data: CorrectionDraft, update: UpdateDraft) => ReactNode;
}

/** AI 识别后的校对页：左侧编辑，右侧预览，确认后保存到错题本 */
export function CorrectionEditor({ initialData, onSave, onSaveAndNext, onCancel, onDiscard, imagePreview, initialSubjectId, aiTimeout, figureTools }: CorrectionEditorProps) {
    const { timeZone } = useTimeZone();
    const { t, language } = useLanguage();
    // 「按原样入库」路径用占位空格通过 ParsedQuestionSchema 的 min(1) 校验，此处还原为空串，
    // 与手工录入留空时的编辑体验一致
    const blankToEmpty = (text: string) => (text.trim() ? text : "");
    const [tabletPane, setTabletPane] = useState<"edit" | "preview">("edit");
    const [data, setData] = useState<CorrectionDraft>({
        ...initialData,
        answerText: blankToEmpty(initialData.answerText),
        analysis: blankToEmpty(initialData.analysis),
        wrongAnswerText: initialData.wrongAnswerText || "",
        mistakeAnalysis: initialData.mistakeAnalysis || "",
        mistakeStatus: initialData.mistakeStatus || "unknown",
        subjectId: initialSubjectId,
        gradeSemester: initialData.gradeSemester || "",
    });
    const gradeEdited = useRef(false);
    const questionTextRef = useRef<HTMLTextAreaElement>(null);
    // 校对页内容尚未入库，刷新或关闭前提示，避免误丢已校对内容
    useEffect(() => {
        const handler = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", handler);
        return () => window.removeEventListener("beforeunload", handler);
    }, []);
    const update = (fields: Partial<CorrectionDraft>) => {
        if ('gradeSemester' in fields) gradeEdited.current = true;
        setData(prev => ({ ...prev, ...fields }));
    };
    const [savedFigure, setSavedFigure] = useState<{ figureSvg: string | null; figureImage: string | null } | null>(() => (
        initialData.hasFigure || initialData.figureSvg || initialData.figureImage
            ? { figureSvg: initialData.figureSvg ?? null, figureImage: initialData.figureImage ?? null }
            : null
    ));
    // 配图工具在渲染期接收更新函数；不读取 gradeEdited ref，避免渲染期访问 ref
    const updateFigure = (fields: Partial<CorrectionDraft>) => {
        if (fields.hasFigure || fields.figureSvg || fields.figureImage) {
            setSavedFigure((prev) => ({
                figureSvg: fields.figureSvg !== undefined ? (fields.figureSvg ?? null) : (prev?.figureSvg ?? null),
                figureImage: fields.figureImage !== undefined ? (fields.figureImage ?? null) : (prev?.figureImage ?? null),
            }));
        }
        setData(prev => ({ ...prev, ...fields }));
    };
    const hasCurrentFigure = Boolean(data.hasFigure || data.figureSvg || data.figureImage);
    const showNoFigureSwitch = hasCurrentFigure || savedFigure !== null;
    const toggleNoFigure = (noFigure: boolean) => {
        if (noFigure) {
            if (data.figureSvg || data.figureImage) {
                setSavedFigure({ figureSvg: data.figureSvg ?? null, figureImage: data.figureImage ?? null });
            }
            setData(prev => ({ ...prev, hasFigure: false, figureSvg: null, figureImage: null }));
            return;
        }
        setData(prev => ({
            ...prev,
            hasFigure: Boolean(savedFigure?.figureSvg || savedFigure?.figureImage),
            figureSvg: savedFigure?.figureSvg ?? null,
            figureImage: savedFigure?.figureImage ?? null,
        }));
    };
    // 显示按星级建议的分组；未手工选卷时，保存由服务端按最新分组状态决定。
    const { groups: paperGroups } = usePaperGroups();
    const defaultPaperLevelKey = getDefaultPaperLevelKey(data.difficultyStars);
    const paperLevel = data.paperLevel || (defaultPaperLevelKey
        ? paperGroups.find((group) => group.key === defaultPaperLevelKey && group.isActive)?.id : undefined) || "";
    const [isReanswering, setIsReanswering] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    // GeoGebra 动态演示默认关闭，用户在设置中开启后才显示
    const [geogebraEnabled, setGeogebraEnabled] = useState(false);
    const [educationStage, setEducationStage] = useState<string | undefined>(undefined);
    const [notebooks, setNotebooks] = useState<Notebook[]>([]);

    // 加载错题本（推断知识点学科）和用户信息（计算当前年级）
    useEffect(() => {
        apiClient.get<Notebook[]>("/api/notebooks")
            .then(setNotebooks)
            .catch(err => frontendLogger.error('[CorrectionEditor]', 'Failed to fetch notebooks', { error: err }));

        apiClient.get<UserProfile>("/api/user")
            .then(user => {
                setGeogebraEnabled(!!user?.enableGeogebra);
                if (user) {
                    const grade = getFixedQuestionGrade(user, timeZone);
                    setData(prev => prev.gradeSemester || gradeEdited.current ? prev : { ...prev, gradeSemester: grade || '' });
                    setEducationStage(user.educationStage || undefined);
                }
            })
            .catch(err => frontendLogger.error('[CorrectionEditor]', 'Failed to fetch user info for grade calculation', { error: err }));
    }, [language, timeZone]);

    // 按修正后的题目重新解题
    const handleReanswer = async () => {
        if (!data.questionText.trim()) {
            toast.warning(t.editor.enterQuestionFirst || 'Please enter question text first');
            return;
        }

        setIsReanswering(true);
        try {
            const requestBody = buildReanswerRequestBody({
                questionText: data.questionText,
                language,
                subject: data.subject,
                imagePreview,
                gradeSemester: data.gradeSemester ?? undefined,
                subjectId: data.subjectId,
            });
            frontendLogger.info('[Reanswer]', requestBody.imageBase64 ? 'Sending image + text (image available for mistake analysis)' : 'Sending text only (no image available)', { timeout: aiTimeout });

            const result = await apiClient.post<ReanswerQuestionResult>("/api/reanswer", requestBody, { timeout: aiTimeout || 180000, recoverable: true });
            setData(prev => ({
                ...prev,
                answerText: result.answerText,
                analysis: result.analysis,
                knowledgePoints: result.knowledgePoints,
                wrongAnswerText: result.wrongAnswerText || "",
                mistakeAnalysis: result.mistakeAnalysis || "",
                mistakeStatus: normalizeMistakeStatusForSave(result.mistakeStatus, result.wrongAnswerText),
                // 重新解题给出星级时更新，否则保留原星级
                difficultyStars: result.difficultyStars ?? prev.difficultyStars,
                // 重新解题给出题型时更新，否则保留原题型
                questionType: result.questionType ?? prev.questionType,
            }));
            toast.success(t.editor.reanswerSuccess || '✅ Answer and analysis updated!');
        } catch (error) {
            frontendLogger.error('[CorrectionEditor]', 'Reanswer failed', { error });
            toast.error(getReanswerErrorMessage(error, t));
        } finally {
            setIsReanswering(false);
        }
    };

    const submitSave = async (handler: (draft: CorrectionDraft) => Promise<void>) => {
        if (!data.subjectId) {
            toast.warning(t.editor.messages?.selectNotebook || "Please select a notebook");
            return;
        }
        if (isSaving) return; // 防止重复点击
        setIsSaving(true);
        try {
            await handler({ ...data, paperLevel: data.paperLevel || undefined, mistakeStatus: normalizeMistakeStatusForSave(data.mistakeStatus, data.wrongAnswerText) });
        } finally {
            setIsSaving(false);
        }
    };

    const handleSave = () => submitSave(onSave);
    const handleSaveAndNext = () => (onSaveAndNext ? submitSave(onSaveAndNext) : Promise.resolve());

    const markdownPlaceholder = t.editor.placeholder || "Supports Markdown and LaTeX...";
    const tagSubject = inferSubjectFromName(notebooks.find(n => n.id === data.subjectId)?.name || null) || inferSubjectFromName(data.subject || null) || undefined;

    return (
        <div className="space-y-6 pb-24 lg:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-2xl font-bold">{t.editor.title}</h2>
                <div className="flex flex-wrap gap-2">
                    {onDiscard && (
                        <Button variant="ghost" onClick={onDiscard} disabled={isSaving}>
                            {t.editor.discard}
                        </Button>
                    )}
                    <Button variant="outline" onClick={onCancel}>
                        {t.editor.cancel}
                    </Button>
                    <Button variant={onSaveAndNext ? "outline" : "default"} onClick={handleSave} disabled={isSaving}>
                        {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        {isSaving ? (t.common?.pleaseWait || "Please wait...") : t.editor.save}
                    </Button>
                    {onSaveAndNext && (
                        <Button onClick={handleSaveAndNext} disabled={isSaving}>
                            {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                            {isSaving ? (t.common?.pleaseWait || "Please wait...") : t.editor.saveAndNext}
                        </Button>
                    )}
                </div>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-muted p-1 lg:hidden" role="tablist" aria-label={t.editor.editPreviewTabs}>
                <button
                    type="button"
                    role="tab"
                    aria-selected={tabletPane === "edit"}
                    aria-controls="correction-edit-pane"
                    onClick={() => setTabletPane("edit")}
                    className={cn("flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors", tabletPane === "edit" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground")}
                >
                    {t.editor.editPane}
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={tabletPane === "preview"}
                    aria-controls="correction-preview-pane"
                    onClick={() => setTabletPane("preview")}
                    className={cn("flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors", tabletPane === "preview" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground")}
                >
                    {t.editor.previewPane}
                </button>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
                {/* 左侧：编辑区 */}
                <div id="correction-edit-pane" className={cn("space-y-6", tabletPane === "preview" && "hidden lg:block")}>
                    {imagePreview && (
                        <Card>
                            <CardContent className="p-4">
                                <img src={imagePreview} alt="Original" className="w-full rounded-md" />
                            </CardContent>
                        </Card>
                    )}

                    <MetaFields data={data} paperLevel={paperLevel} onChange={update} />

                    <div className="space-y-2">
                        <Label>{t.editor.question}</Label>
                        <MarkdownEditor
                            defaultMode="preview"
                            value={data.questionText}
                            onChange={(questionText) => update({ questionText })}
                            textareaRef={questionTextRef}
                            className="min-h-[150px] font-mono text-base md:text-sm"
                            placeholder={markdownPlaceholder}
                            sourceTools={(
                                <PinyinToolbar
                                    value={data.questionText}
                                    onChange={(questionText) => update({ questionText })}
                                    textareaRef={questionTextRef}
                                    subject={tagSubject}
                                />
                            )}
                        />
                        <Button
                            variant="default"
                            size="sm"
                            onClick={handleReanswer}
                            disabled={isReanswering || !data.questionText.trim()}
                            className="w-full bg-gradient-to-r from-indigo-600 to-violet-500 hover:from-indigo-700 hover:to-violet-600 text-white font-medium"
                        >
                            {isReanswering ? (
                                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />{t.editor.reanswering || 'AI solving...'}</>
                            ) : (
                                <><RefreshCw className="mr-2 h-4 w-4" />{t.editor.reanswer || '🔄 Reanswer (based on corrected question)'}</>
                            )}
                        </Button>
                        <p className="text-xs text-muted-foreground">
                            {t.editor.reanswerHint || '💡 If the question was misrecognized, correct it and click to regenerate answer'}
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label>{t.editor.tags}</Label>
                        <TagInput
                            value={data.knowledgePoints}
                            onChange={(knowledgePoints) => update({ knowledgePoints })}
                            placeholder={t.editor.tagsPlaceholder || "Enter knowledge tags..."}
                            enterHint={t.editor.createTagHint}
                            subject={tagSubject}
                            gradeStage={educationStage}
                        />
                        <p className="text-xs text-muted-foreground">
                            {t.editor.tagsHint || "💡 Tag suggestions will appear as you type"}
                        </p>
                    </div>

                    <div className="space-y-2">
                        <Label>{t.editor.answer}</Label>
                        <MarkdownEditor defaultMode="preview" value={data.answerText} onChange={(answerText) => update({ answerText })} className="min-h-[100px] font-mono text-base md:text-sm" placeholder={markdownPlaceholder} />
                    </div>

                    <div className="space-y-2">
                        <Label>{t.editor.analysis}</Label>
                        <MarkdownEditor defaultMode="preview" value={data.analysis} onChange={(analysis) => update({ analysis })} className="min-h-[200px] font-mono text-base md:text-sm" placeholder={markdownPlaceholder} />
                    </div>

                    <MistakeFields data={data} onChange={update} />
                </div>

                {/* 右侧：预览区 */}
                <div id="correction-preview-pane" className={cn(tabletPane === "edit" && "hidden lg:block")}>
                    <PreviewPanel
                        data={data}
                        figureTools={(
                            <>
                                {showNoFigureSwitch && (
                                    <div className="mt-3 flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                                        <div>
                                            <Label htmlFor="correction-no-figure-switch" className="cursor-pointer font-normal">
                                                {t.figure.noFigureToggle}
                                            </Label>
                                            <p className="text-xs text-muted-foreground">{t.figure.noFigureToggleHint}</p>
                                        </div>
                                        <Switch
                                            id="correction-no-figure-switch"
                                            checked={!hasCurrentFigure}
                                            onCheckedChange={toggleNoFigure}
                                            aria-label={t.figure.noFigureToggle}
                                        />
                                    </div>
                                )}
                                {figureTools?.(data, updateFigure)}
                            </>
                        )}
                    >
                        {geogebraEnabled && <GeogebraDraft data={data} onChange={update} />}
                    </PreviewPanel>
                </div>
            </div>

            {/* 手机端底部固定保存栏，避免长表单滚动后还要回到顶部保存；z-[45] 需高于全局底部导航（z-40）且低于弹窗（z-50） */}
            <div data-testid="correction-mobile-save-bar" className="fixed inset-x-0 bottom-0 z-[45] flex gap-2 border-t bg-background/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
                {onDiscard && (
                    <Button variant="ghost" className="flex-1" onClick={onDiscard} disabled={isSaving}>
                        {t.editor.discard}
                    </Button>
                )}
                <Button variant="outline" className="flex-1" onClick={onCancel}>
                    {t.editor.cancel}
                </Button>
                <Button variant={onSaveAndNext ? "outline" : "default"} className="flex-1" onClick={handleSave} disabled={isSaving}>
                    {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    {isSaving ? (t.common?.pleaseWait || "Please wait...") : t.editor.save}
                </Button>
                {onSaveAndNext && (
                    <Button className="flex-1" onClick={handleSaveAndNext} disabled={isSaving}>
                        {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        {isSaving ? (t.common?.pleaseWait || "Please wait...") : t.editor.saveAndNext}
                    </Button>
                )}
            </div>
        </div>
    );
}
