"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeft, CheckCircle2, FileQuestion, Loader2, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { DifficultyStars } from "@/components/difficulty-stars";
import { GeogebraSection } from "@/components/error-detail/geogebra-section";
import { ImageViewer } from "@/components/error-detail/image-viewer";
import { MarkdownFieldCard } from "@/components/error-detail/markdown-field-card";
import { NotesCard } from "@/components/error-detail/notes-card";
import { QuestionCard } from "@/components/error-detail/question-card";
import { SubQuestionsCard } from "@/components/error-detail/sub-questions-card";
import { ToggleImage } from "@/components/error-detail/toggle-image";
import { WrongAnswerCard } from "@/components/error-detail/wrong-answer-card";
import { FixLatexButton } from "@/components/fix-latex-button";
import { GenerateAnalysisFigureButton } from "@/components/generate-analysis-figure-button";
import { MasteryPanel } from "@/components/mastery-panel";
import { MasteryStatusBadge } from "@/components/mastery-status-badge";
import { QuestionFigure } from "@/components/question-figure";
import { RegenerateAnswerButton } from "@/components/regenerate-answer-button";
import { ReviewQueueNav } from "@/components/review-queue-nav";
import { ShortIdBadge } from "@/components/short-id-badge";
import { SvgAnimationExplainer } from "@/components/svg-animation-explainer";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageLoading } from "@/components/ui/page-loading";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuestionNo } from "@/contexts/QuestionNumberingContext";
import { apiClient } from "@/lib/api-client";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import {
    getReviewQueuePosition,
    readReviewQueue,
    removeFromReviewQueue,
    syncQueuePositionAnchor,
} from "@/lib/navigation/review-queue";
import type { ReviewQueuePosition } from "@/lib/navigation/review-queue";
import { useStudentSimpleMode } from "@/lib/hooks/use-student-simple-mode";
import { usePageTitle } from "@/lib/page-title";
import type { ErrorItemDetail } from "@/components/error-detail/types";
import type { MasteryStatus } from "@/lib/mastery-status";
import type { UserProfile } from "@/types/api";

/** 仅接受站内相对路径作为返回目标，避免开放重定向 */
function sanitizeReturnTo(value: string | null): string | null {
    if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
    return value;
}

function ErrorDetailContent() {
    const params = useParams();
    const router = useRouter();
    const searchParams = useSearchParams();
    const returnTo = sanitizeReturnTo(searchParams.get("returnTo"));
    const { data: session } = useSession();
    const isAdmin = session?.user?.role === "admin";
    const { isSimpleMode } = useStudentSimpleMode();
    const { t, language } = useLanguage();
    const [item, setItem] = useState<ErrorItemDetail | null>(null);
    const questionNoOf = useQuestionNo();
    usePageTitle(t.detail.title, item?.subject?.name, item ? questionNoOf(item) : null);
    const [loading, setLoading] = useState(true);
    // 放大查看的图片地址，为空时不显示查看器
    const [viewerImageUrl, setViewerImageUrl] = useState<string | null>(null);
    const [showReferenceImage, setShowReferenceImage] = useState(false);
    const [educationStage, setEducationStage] = useState<string | undefined>(undefined);
    // GeoGebra 动态演示默认关闭，用户在设置中开启后才显示
    const [geogebraEnabled, setGeogebraEnabled] = useState(false);
    // SVG 动画讲解默认开启，用户可在设置中关闭
    const [svgAnimationEnabled, setSvgAnimationEnabled] = useState(true);
    // 学生端答案与解析默认折叠；管理员视角始终展开
    const [collapseAnswers, setCollapseAnswers] = useState(false);
    const [studentFocusMode, setStudentFocusMode] = useState(false);
    // 复习状态由手动标熟、举一反三记录和掌握概率共同决定，随掌握面板或一键标熟同步更新
    const [masteryStatus, setMasteryStatus] = useState<MasteryStatus | null>(null);
    const [togglingMastered, setTogglingMastered] = useState(false);
    const [masteryRefreshKey, setMasteryRefreshKey] = useState(0);
    const [savingDifficulty, setSavingDifficulty] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [queuePosition, setQueuePosition] = useState<ReviewQueuePosition | null>(null);
    // 保存冲突校验使用的最新读取版本；其他接口只返回局部字段时异步回读刷新
    const updatedAtRef = useRef<string | undefined>(undefined);
    const pendingUpdatedAt = useRef<Promise<void> | null>(null);
    // 连续切题时同一页面保持挂载：请求序号用于丢弃过期响应，避免旧题覆盖当前题
    const itemRequestSeq = useRef(0);

    const currentItemId = typeof params.id === "string" ? params.id : "";

    useEffect(() => {
        if (typeof window === "undefined" || !currentItemId) return;
        const position = getReviewQueuePosition(readReviewQueue(window.sessionStorage, "error-item"), currentItemId);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 客户端挂载或切题后读取 sessionStorage 中的连续核对队列
        setQueuePosition(position);
        if (position?.positionKey) {
            syncQueuePositionAnchor(window.sessionStorage, position.positionKey, currentItemId);
        }
    }, [currentItemId]);

    const navigateQueueItem = useCallback((targetId: string) => {
        if (typeof window !== "undefined" && queuePosition?.positionKey) {
            syncQueuePositionAnchor(window.sessionStorage, queuePosition.positionKey, targetId);
        }
        // 使用 replace 切换上下题，避免把用户困在多层详情页历史栈里
        router.replace(`/error-items/${targetId}`);
    }, [queuePosition, router]);

    const fetchItem = useCallback(async (id: string) => {
        const seq = ++itemRequestSeq.current;
        try {
            const data = await apiClient.get<ErrorItemDetail>(`/api/error-items/${id}`);
            // 切题或卸载后到达的旧响应不能覆盖当前题目的内容与版本号
            if (seq !== itemRequestSeq.current) return;
            setItem(data);
            updatedAtRef.current = data.updatedAt;
        } catch (error) {
            // 旧题请求失败时仍会触发 effect cleanup，不能把用户从当前题踢回列表
            if (seq !== itemRequestSeq.current) return;
            frontendLogger.error('[ErrorDetail]', 'Failed to fetch error item', { error });
            toast.error(t.common?.messages?.loadFailed || 'Failed to load item');
            router.push("/notebooks");
        } finally {
            if (seq === itemRequestSeq.current) setLoading(false);
        }
    }, [router, t]);

    useEffect(() => {
        // 切题后先清掉上一题，避免旧内容短暂显示在新题地址下
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：切换题目时重置状态
        setItem(null);
        updatedAtRef.current = undefined;
        setLoading(true);
    }, [params.id]);

    useEffect(() => {
        let cancelled = false;
        apiClient.get<UserProfile>("/api/user")
            .then(user => {
                if (cancelled) return;
                if (user && user.educationStage) {
                    setEducationStage(user.educationStage);
                }
                setGeogebraEnabled(!!user?.enableGeogebra);
                setSvgAnimationEnabled(user?.enableSvgAnimation !== false);
            })
            .catch(err => frontendLogger.error('[ErrorDetail]', 'Failed to fetch user info', { error: err }));

        // 全局设置决定学生端答案/解析是否默认折叠；管理员视角始终展开
        apiClient.get<{ collapseAnswersForStudents?: boolean; studentFocusMode?: boolean }>("/api/settings")
            .then(settings => {
                // 会话角色到达后 effect 会重跑，旧请求不能覆盖新的判断
                const isStudent = session?.user?.role !== "admin";
                if (!cancelled) {
                    setCollapseAnswers(isStudent && settings.collapseAnswersForStudents !== false);
                    setStudentFocusMode(isStudent && settings.studentFocusMode === true);
                }
            })
            .catch(err => frontendLogger.warn('[ErrorDetail]', 'Failed to read answer collapse setting', { error: err }));

        if (params.id) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入页面或条件变化时加载，请求前后更新加载状态和结果
            fetchItem(params.id as string);
        }
        return () => {
            cancelled = true;
            // 卸载或切题时让尚未返回的题目请求失效
            itemRequestSeq.current += 1;
        };
    }, [params.id, fetchItem, session?.user?.role]);

    const updateItem = useCallback((fields: Partial<ErrorItemDetail>) => {
        if (fields.updatedAt !== undefined) {
            updatedAtRef.current = fields.updatedAt;
        }
        setItem((current) => current && { ...current, ...fields });
        // 局部更新接口（上传配图、重生成答案等）不返回 updatedAt：回读最新版本，
        // 避免随后保存时把本次修改误判为他人并发编辑。
        if (fields.updatedAt === undefined && params.id) {
            pendingUpdatedAt.current = apiClient.get<ErrorItemDetail>(`/api/error-items/${params.id as string}`)
                .then((data) => {
                    updatedAtRef.current = data.updatedAt;
                    setItem((current) => current && { ...current, updatedAt: data.updatedAt });
                })
                .catch((error) => frontendLogger.warn('[ErrorDetail]', 'Failed to refresh update timestamp', { error }));
        }
    }, [params.id]);

    // 保存字段并合并到页面状态，失败时抛出，由各卡片提示；带上读取时的 updatedAt 供并发编辑校验
    const saveFields = async (fields: Partial<ErrorItemDetail>) => {
        if (!item) return;
        if (pendingUpdatedAt.current) {
            await pendingUpdatedAt.current;
            pendingUpdatedAt.current = null;
        }
        const updated = await apiClient.put<Pick<ErrorItemDetail, "updatedAt">>(`/api/error-items/${item.id}`, {
            ...fields,
            ...(updatedAtRef.current ? { expectedUpdatedAt: updatedAtRef.current } : {}),
        });
        updateItem({ ...fields, ...(updated.updatedAt ? { updatedAt: updated.updatedAt } : {}) });
    };

    const reload = async () => {
        if (item) await fetchItem(item.id);
    };

    const handleDifficultyChange = async (difficultyStars: number | null) => {
        if (!item) return;
        const previous = item.difficultyStars ?? null;
        updateItem({ difficultyStars });
        setSavingDifficulty(true);
        try {
            const updated = await apiClient.put<Pick<ErrorItemDetail, "paperLevel">>(`/api/error-items/${item.id}`, { difficultyStars });
            updateItem({ paperLevel: updated.paperLevel });
        } catch (error) {
            updateItem({ difficultyStars: previous });
            frontendLogger.error('[ErrorDetail]', 'Failed to save difficulty', { error });
            toast.error(t.difficulty.saveFailed);
        } finally {
            setSavingDifficulty(false);
        }
    };

    // 动画按语言分别保存，生成或删除只影响对应语言的版本
    const handleSvgAnimationChange = useCallback((animationLanguage: 'zh' | 'en', svgAnimation: string | null) => {
        updateItem({ [animationLanguage === 'en' ? 'svgAnimationEn' : 'svgAnimation']: svgAnimation });
    }, [updateItem]);

    const deleteItem = async () => {
        if (!item || deleting) return;
        if (!(await confirmDialog(t.common?.messages?.confirmDelete || 'Are you sure you want to delete this error item?', { destructive: true }))) return;

        setDeleting(true);
        try {
            await apiClient.delete(`/api/error-items/${item.id}/delete`);
            toast.success(t.common?.messages?.deleteSuccess || 'Deleted successfully');
            const fallbackHref = returnTo ?? (item.subjectId ? `/notebooks/${item.subjectId}` : '/notebooks');
            if (typeof window !== "undefined") {
                const { nextId, returnHref } = removeFromReviewQueue(window.sessionStorage, "error-item", item.id);
                if (nextId && !returnTo) {
                    router.replace(`/error-items/${nextId}`);
                    return;
                }
                router.push(returnTo ?? returnHref ?? fallbackHref, { scroll: false });
                return;
            }
            router.push(fallbackHref, { scroll: false });
        } catch (error) {
            frontendLogger.error('[ErrorDetail]', 'Failed to delete error item', { error });
            toast.error(t.common?.messages?.deleteFailed || 'Delete failed');
        } finally {
            setDeleting(false);
        }
    };

    const handleToggleMastered = async () => {
        if (!item || togglingMastered) return;
        const nextMastered = !(item.masterySource === "manual" && masteryStatus === "mastered");
        setTogglingMastered(true);
        try {
            const result = await apiClient.patch<{
                masteryStatus: MasteryStatus;
                masteryLevel: number;
                masterySource: string | null;
            }>(`/api/error-items/${item.id}/mastery`, { mastered: nextMastered });
            setMasteryStatus(result.masteryStatus);
            setItem((prev) => prev ? { ...prev, masteryLevel: result.masteryLevel, masterySource: result.masterySource } : prev);
            setMasteryRefreshKey((k) => k + 1);
            toast.success(nextMastered ? t.mastery.markedMasteredToast : t.mastery.unmarkedMasteredToast);
        } catch {
            toast.error(t.mastery.toggleMasteredFailed);
        } finally {
            setTogglingMastered(false);
        }
    };

    if (loading) return <PageLoading label={t.common.loading} />;
    if (!item) return <EmptyState icon={FileQuestion} title={t.detail.notFound || "Item not found"} className="m-4 md:m-8" />;

    // 只读共享成员可查看与练习，但不能修改题目内容或生成/删除配图与动画
    const readOnly = item.canWrite === false || studentFocusMode;
    const shouldCollapseAnswers = collapseAnswers || studentFocusMode;
    const expandConfirmPrompt = studentFocusMode ? t.detail.confirmExpandAnswer : undefined;
    const backHref = returnTo ?? queuePosition?.returnHref ?? (item.subjectId ? `/notebooks/${item.subjectId}` : "/notebooks");

    return (
        <main className="min-h-screen">
            <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <Link href={backHref} scroll={false}>
                            <Button variant="ghost" size="icon" className="-ml-2">
                                <ArrowLeft className="h-5 w-5" />
                                <span className="sr-only">{t.common?.back || "Back"}</span>
                            </Button>
                        </Link>
                        <h1 className="text-2xl font-bold tracking-tight">{t.detail.title}</h1>
                        <ShortIdBadge shortId={item.shortId} seqNo={item.seqNo} />
                        <DifficultyStars size="md" value={item.difficultyStars} onChange={handleDifficultyChange} disabled={savingDifficulty || readOnly || isSimpleMode} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {queuePosition && <ReviewQueueNav position={queuePosition} onNavigate={navigateQueueItem} />}
                        {!readOnly && !isSimpleMode && <FixLatexButton errorItemId={item.id} fields={item} onDone={updateItem} onReload={reload} />}
                        <Link href={`/practice?id=${item.id}`}>
                            <Button variant="outline" size="sm">
                                <RefreshCw className="mr-2 h-4 w-4" />
                                {t.detail.practice}
                            </Button>
                        </Link>
                        {masteryStatus && <MasteryStatusBadge status={masteryStatus} className="h-8 self-center px-3" />}
                        {!readOnly && ((item.masterySource === "manual" && masteryStatus === "mastered") || masteryStatus !== "mastered") && (
                            <Button
                                variant={item.masterySource === "manual" && masteryStatus === "mastered" ? "secondary" : "outline"}
                                size="sm"
                                onClick={handleToggleMastered}
                                disabled={togglingMastered}
                                data-testid="toggle-mastered-button"
                            >
                                {togglingMastered
                                    ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                                    : item.masterySource === "manual" && masteryStatus === "mastered"
                                        ? <RotateCcw className="mr-1.5 h-4 w-4" />
                                        : <CheckCircle2 className="mr-1.5 h-4 w-4" />}
                                {item.masterySource === "manual" && masteryStatus === "mastered" ? t.mastery.unmarkMastered : t.mastery.markMastered}
                            </Button>
                        )}
                        {!readOnly && (isAdmin || item.role === "owner") && (
                            <Button variant="ghost" size="sm" onClick={deleteItem} disabled={deleting} className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40">
                                {deleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
                                {t.detail.delete || "Delete"}
                            </Button>
                        )}
                    </div>
                </div>

                {/* 桌面双列：左侧题目与作答，右侧解析与错因，题目和解析同屏可见；移动端按自然阅读顺序堆叠 */}
                <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
                    <div className="space-y-6">
                        <QuestionCard item={item} educationStage={educationStage} saveFields={saveFields} onUpdate={updateItem} reload={reload} onEnlarge={setViewerImageUrl} readOnly={readOnly} />
                        <SubQuestionsCard item={item} saveFields={saveFields} readOnly={readOnly} />

                        <MarkdownFieldCard
                            title={t.detail.correctAnswer}
                            value={item.answerText}
                            onSave={(answerText) => saveFields({ answerText })}
                            logLabel="answer"
                            rows={5}
                            placeholder={t.detail.answerPlaceholder}
                            cardClassName="border-primary/20"
                            titleClassName="text-primary"
                            contentClassName="font-semibold"
                            readOnly={readOnly}
                            collapsible={shouldCollapseAnswers}
                            defaultCollapsed={shouldCollapseAnswers}
                            confirmBeforeExpand={expandConfirmPrompt}
                            headerActions={!isSimpleMode ? <RegenerateAnswerButton errorItemId={item.id} onDone={(updated) => updateItem({ answerText: updated.answerText ?? "", analysis: updated.analysis ?? "" })} onReload={reload} /> : undefined}
                        >
                            {item.referenceImageUrl && (
                                <div className="pt-3">
                                    <ToggleImage src={item.referenceImageUrl} alt={t.detail.referenceImageAlt} showLabel={t.detail.viewImage} hideLabel={t.detail.hideImage} visible={showReferenceImage} onVisibleChange={setShowReferenceImage} onEnlarge={setViewerImageUrl} />
                                </div>
                            )}
                        </MarkdownFieldCard>
                        <WrongAnswerCard item={item} saveFields={saveFields} onEnlarge={setViewerImageUrl} readOnly={readOnly} />
                    </div>

                    <div className="space-y-6">
                        <MarkdownFieldCard
                            title={t.detail.analysis}
                            value={item.analysis}
                            onSave={(analysis) => saveFields({ analysis })}
                            logLabel="analysis"
                            rows={12}
                            placeholder={t.detail.analysisPlaceholder}
                            readOnly={readOnly}
                            collapsible={shouldCollapseAnswers}
                            defaultCollapsed={shouldCollapseAnswers}
                            confirmBeforeExpand={expandConfirmPrompt}
                            headerActions={!isSimpleMode ? <>
                                <RegenerateAnswerButton errorItemId={item.id} onDone={(updated) => updateItem({ answerText: updated.answerText ?? "", analysis: updated.analysis ?? "" })} onReload={reload} />
                                <GenerateAnalysisFigureButton errorItemId={item.id} onDone={(analysisFigureSvg) => updateItem({ analysisFigureSvg })} onReload={reload} />
                            </> : undefined}
                        >
                            {item.analysisFigureSvg && (
                                <div className="pt-3">
                                    <QuestionFigure svg={item.analysisFigureSvg} />
                                </div>
                            )}
                        </MarkdownFieldCard>
                        <MarkdownFieldCard
                            title={t.detail?.mistakeAnalysis || "Mistake Analysis"}
                            value={item.mistakeAnalysis}
                            onSave={(mistakeAnalysis) => saveFields({ mistakeAnalysis })}
                            logLabel="mistake analysis"
                            rows={8}
                            editorLabel={t.editor?.mistakeAnalysis || "Mistake Cause Analysis"}
                            emptyText={t.detail?.noMistakeAnalysis || "No mistake analysis yet."}
                            readOnly={readOnly}
                        />
                        <MasteryPanel errorItemId={item.id} subQuestions={item.subQuestions} refreshKey={masteryRefreshKey} onMasteryStatusChange={setMasteryStatus} />
                    </div>
                </div>

                <div className="space-y-6">
                    {svgAnimationEnabled && (
                        // 切换界面语言时自动显示对应语言的动画；key 让播放器随语言重新加载
                        <SvgAnimationExplainer
                            key={language}
                            errorItemId={item.id}
                            svgAnimation={language === 'en' ? item.svgAnimationEn : item.svgAnimation}
                            hasOtherLanguage={!!(language === 'en' ? item.svgAnimation : item.svgAnimationEn)}
                            onChange={handleSvgAnimationChange}
                            readOnly={readOnly}
                        />
                    )}

                    {geogebraEnabled && <GeogebraSection errorItemId={item.id} commands={item.geogebraCommands} onUpdate={updateItem} readOnly={readOnly} />}

                    <NotesCard item={item} onUpdate={updateItem} readOnly={readOnly} />
                </div>
            </div>

            <ImageViewer src={viewerImageUrl} onClose={() => setViewerImageUrl(null)} />
        </main>
    );
}

export default function ErrorDetailPage() {
    const { t } = useLanguage();
    return (
        <Suspense fallback={<PageLoading label={t.common.loading} />}>
            <ErrorDetailContent />
        </Suspense>
    );
}
