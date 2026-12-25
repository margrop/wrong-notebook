"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle, Eye, EyeOff, ExternalLink, Image as ImageIcon, Loader2, SkipForward, XCircle } from "lucide-react";
import Link from "next/link";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { ImageViewer } from "@/components/error-detail/image-viewer";
import { QuestionFigure } from "@/components/question-figure";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { SubQuestionResultEditor, createSubQuestionResultDraft, draftToSubResultsPayload } from "@/components/sub-question-result-editor";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants/pagination";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { parseSubQuestions } from "@/lib/question/sub-questions";
import type { SubQuestionResultDraft } from "@/components/sub-question-result-editor";
import type { DueReviewItem, PaginatedResponse, PracticeResult } from "@/types/api";

/** 逐小问 AI 判题的超时时间，与练习判题一致 */
const REVIEW_AI_TIMEOUT = 180000;

interface ReviewSessionProps {
    /** 结束顺序复习并回到列表 */
    onClose: () => void;
    /** 本轮复习题数上限；省略时按默认分页懒加载全部到期题 */
    limit?: number;
    /** 从原题详情返回时恢复到的错题 ID */
    initialItemId?: string | null;
    /** 限定复习的错题本 ID */
    subjectId?: string;
}

/**
 * 按顺序复习：逐题显示到期错题，用户对照答案后标记做对或做错。
 * 做对直接标记为已掌握；做错要求填写错因，随作答记录保存。
 */
export function ReviewSession({ onClose, limit, initialItemId, subjectId }: ReviewSessionProps) {
    const { t, language } = useLanguage();
    const [items, setItems] = useState<DueReviewItem[] | null>(null);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [loadingMore, setLoadingMore] = useState(false);
    const [nextLoadError, setNextLoadError] = useState<string | null>(null);
    /** 已加载到第几页；用 ref 判断是否需要继续加载，避免状态更新滞后 */
    const loadedPagesRef = useRef(0);
    const totalPagesRef = useRef(0);
    const [index, setIndex] = useState(0);
    const [revealed, setRevealed] = useState(false);
    const [wrongMode, setWrongMode] = useState(false);
    const [reason, setReason] = useState("");
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [completed, setCompleted] = useState(false);
    /** 顺序复习中点击展开后的原图放大浮层地址 */
    const [viewerSrc, setViewerSrc] = useState<string | null>(null);
    /** 是否在按钮下方展开原题图片 */
    const [showOriginalImage, setShowOriginalImage] = useState(false);
    /** 配图图片加载失败时隐藏，避免破图 */
    const [figureImageFailed, setFigureImageFailed] = useState(false);
    // 多小问题目的逐问结果草稿；单问题目保持整题按钮
    const [subDraft, setSubDraft] = useState<SubQuestionResultDraft[]>([]);

    const sessionLoadFailedRef = useRef(t.review.sessionLoadFailed);
    useEffect(() => {
        sessionLoadFailedRef.current = t.review.sessionLoadFailed;
    }, [t.review.sessionLoadFailed]);

    // 顺序模式先加载第一页，翻到页尾时再取下一页，避免进入时循环拉取全部到期题
    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        setNextLoadError(null);
        try {
            // 选题窗口指定题数时，用 pageSize=limit 一次取回本轮题目，不再翻页
            const pageSize = limit ?? DEFAULT_PAGE_SIZE;
            const response = await apiClient.get<PaginatedResponse<DueReviewItem>>(
                `/api/review/due?page=1&pageSize=${pageSize}${subjectId ? `&subjectId=${encodeURIComponent(subjectId)}` : ""}`,
            );
            let selectedItems = limit ? response.items.slice(0, limit) : response.items;
            let loadedPage = selectedItems.length > 0 ? 1 : 0;
            let totalPages = limit ? 1 : response.totalPages;
            let startIndex = initialItemId ? selectedItems.findIndex((entry) => entry.id === initialItemId) : 0;

            // 从原题详情返回时，若目标题在后续页则继续按页加载直至定位到该题
            while (initialItemId && startIndex === -1 && loadedPage < totalPages) {
                const nextPage = loadedPage + 1;
                const nextResponse = await apiClient.get<PaginatedResponse<DueReviewItem>>(
                    `/api/review/due?page=${nextPage}&pageSize=${DEFAULT_PAGE_SIZE}${subjectId ? `&subjectId=${encodeURIComponent(subjectId)}` : ""}`,
                );
                loadedPage = nextPage;
                totalPages = nextResponse.totalPages;
                selectedItems = [...selectedItems, ...nextResponse.items];
                startIndex = selectedItems.findIndex((entry) => entry.id === initialItemId);
            }

            loadedPagesRef.current = loadedPage;
            totalPagesRef.current = totalPages;
            setItems(selectedItems);
            setTotal(limit ? Math.min(response.total, limit) : response.total);
            setIndex(startIndex >= 0 ? startIndex : 0);
            setCompleted(selectedItems.length === 0);
        } catch (error) {
            frontendLogger.error('[ReviewSession]', 'Failed to load due reviews', { error });
            setLoadError(sessionLoadFailedRef.current);
        } finally {
            setLoading(false);
        }
    }, [initialItemId, limit, subjectId]);

    /** 取下一页并追加；失败时保留当前题，供用户重试 */
    const loadMore = useCallback(async (): Promise<boolean> => {
        const nextPage = loadedPagesRef.current + 1;
        if (nextPage > totalPagesRef.current) return false;
        setLoadingMore(true);
        setNextLoadError(null);
        try {
            const response = await apiClient.get<PaginatedResponse<DueReviewItem>>(
                `/api/review/due?page=${nextPage}&pageSize=${DEFAULT_PAGE_SIZE}${subjectId ? `&subjectId=${encodeURIComponent(subjectId)}` : ""}`,
            );
            loadedPagesRef.current = nextPage;
            totalPagesRef.current = response.totalPages;
            setTotal(response.total);
            setItems(prev => [...(prev ?? []), ...response.items]);
            return true;
        } catch (error) {
            frontendLogger.error('[ReviewSession]', 'Failed to load next review page', { error });
            setNextLoadError(sessionLoadFailedRef.current);
            return false;
        } finally {
            setLoadingMore(false);
        }
    }, [subjectId]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入顺序模式时加载第一页
        void load();
    }, [load]);

    const resetQuestion = () => {
        setRevealed(false);
        setWrongMode(false);
        setReason("");
        setSaveError(null);
        setSubDraft([]);
        setShowOriginalImage(false);
        setFigureImageFailed(false);
    };

    const goNext = (currentIndex: number) => {
        resetQuestion();
        if (!items) return;
        if (currentIndex + 1 < items.length) {
            setIndex(currentIndex + 1);
            return;
        }
        // 当前页已看完：按需取下一页后再前进；全部加载完才结束本轮
        if (loadedPagesRef.current < totalPagesRef.current) {
            void loadMore().then((loaded) => {
                if (loaded) setIndex(currentIndex + 1);
                else if (loadedPagesRef.current >= totalPagesRef.current) setCompleted(true);
            });
            return;
        }
        setCompleted(true);
    };

    /** 下一页加载失败后重试：成功后继续到下一题 */
    const retryNextPage = async () => {
        if (await loadMore()) setIndex(index + 1);
    };

    /** 多小问题目：逐问标记后整题结果由服务端汇总，错因随各问结果保存 */
    const recordSubResults = async () => {
        const item = items?.[index];
        if (!item) return;
        const payload = draftToSubResultsPayload(subDraft);
        if (!payload) {
            setSaveError(t.subQuestionResults.needAll);
            return;
        }
        setSaving(true);
        setSaveError(null);
        try {
            await apiClient.post("/api/practice/record", {
                errorItemId: item.id,
                source: "review",
                subResults: payload,
            });
            toast.success(t.review.sessionResultSaved);
            goNext(index);
        } catch (error) {
            frontendLogger.error('[ReviewSession]', 'Failed to save review sub results', { error });
            setSaveError(t.review.sessionSaveFailed);
        } finally {
            setSaving(false);
        }
    };

    const record = async (result: PracticeResult, mistakeAnalysis?: string) => {
        const item = items?.[index];
        if (!item) return;
        setSaving(true);
        setSaveError(null);
        try {
            await apiClient.post("/api/practice/record", {
                errorItemId: item.id,
                result,
                source: "review",
                ...(mistakeAnalysis ? { mistakeAnalysis } : {}),
            });
            toast.success(result === "correct" ? t.review.sessionCorrectSaved : t.review.sessionWrongSaved);
            goNext(index);
        } catch (error) {
            frontendLogger.error('[ReviewSession]', 'Failed to save review result', { error });
            setSaveError(t.review.sessionSaveFailed);
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex justify-center py-12">
                <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (loadError) {
        return (
            <Card className="border-destructive/30">
                <CardContent className="pt-6 space-y-3 text-center">
                    <p className="text-sm text-destructive">{loadError}</p>
                    <Button variant="outline" onClick={() => void load()}>{t.review.sessionRetry}</Button>
                </CardContent>
            </Card>
        );
    }

    if (!items || completed) {
        return (
            <Card className="border-green-500">
                <CardContent className="pt-6 space-y-3 text-center">
                    <CheckCircle className="mx-auto h-10 w-10 text-green-600" />
                    <h2 className="text-xl font-bold">{t.review.sessionCompleted}</h2>
                    <p className="text-sm text-muted-foreground">{t.review.sessionCompletedHint}</p>
                    <Button onClick={onClose}>{t.review.sessionBack}</Button>
                </CardContent>
            </Card>
        );
    }

    const item = items[index];
    const subQuestions = parseSubQuestions(item.subQuestions);
    const progress = t.review.sessionProgress
        .replace("{current}", String(index + 1))
        .replace("{total}", String(total || items.length));
    // 原图与配图图片均不在列表接口响应中；走图片接口按需加载，更新时间保证换图后缓存失效
    const version = new Date(item.updatedAt).getTime();
    const imageUrl = item.hasOriginalImage
        ? `/api/error-items/${encodeURIComponent(item.id)}/image?v=${version}`
        : null;
    const figureImageUrl = `/api/error-items/${encodeURIComponent(item.id)}/image?kind=figure&v=${version}`;
    const preferSvgFigure = !!item.figureSvg && item.figureSource !== "image" && item.figureSource !== "upload";
    const showFigureImage = !preferSvgFigure && (item.hasFigure || item.figureSource === "image" || item.figureSource === "upload") && !figureImageFailed;
    const returnParams = new URLSearchParams({ session: "1", itemId: item.id });
    if (limit) returnParams.set("limit", String(limit));
    const returnBase = subjectId ? `/notebooks/${encodeURIComponent(subjectId)}/study` : "/review";
    const detailHref = `/error-items/${item.id}?returnTo=${encodeURIComponent(`${returnBase}?${returnParams.toString()}`)}`;

    return (
        <Card className="border-primary/40">
            <CardHeader>
                <CardTitle className="flex flex-wrap items-center justify-between gap-2">
                    <span>{t.review.sessionTitle}</span>
                    <span className="flex items-center gap-2 text-sm font-normal text-muted-foreground">
                        {progress}
                        {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                    </span>
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="space-y-2">
                    <MarkdownRenderer content={item.questionText} className="font-medium" />
                    {preferSvgFigure && (
                        <QuestionFigure
                            svg={item.figureSvg}
                            scale={item.figureScale}
                            align={item.figureAlign}
                        />
                    )}
                    {showFigureImage && (
                        <figure className="question-figure my-3">
                            <img
                                src={figureImageUrl}
                                alt={t.figure.alt}
                                className="mx-auto block max-h-96 max-w-full cursor-pointer rounded border bg-white object-contain p-2"
                                onClick={() => setViewerSrc(figureImageUrl)}
                                onError={() => setFigureImageFailed(true)}
                            />
                        </figure>
                    )}
                    {!item.questionText && !preferSvgFigure && !showFigureImage && imageUrl && (
                        <img
                            src={imageUrl}
                            alt={t.detail.originalProblem || "Original Problem"}
                            className="mx-auto max-h-96 max-w-full cursor-pointer rounded border bg-white object-contain"
                            onClick={() => setViewerSrc(imageUrl)}
                        />
                    )}
                    {!item.questionText && !imageUrl && (
                        <p className="text-sm text-muted-foreground italic">{t.review.sessionNoQuestion}</p>
                    )}
                </div>

                <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        {imageUrl && (
                            <Button variant="outline" size="sm" onClick={() => setShowOriginalImage((prev) => !prev)}>
                                {showOriginalImage ? <EyeOff className="mr-1.5 h-4 w-4" /> : <ImageIcon className="mr-1.5 h-4 w-4" />}
                                {showOriginalImage ? t.replaceImage.hide : t.replaceImage.view}
                            </Button>
                        )}
                        <Link href={detailHref}>
                            <Button variant="outline" size="sm">
                                <ExternalLink className="mr-1.5 h-4 w-4" />
                                {t.practice.viewOriginal}
                            </Button>
                        </Link>
                    </div>
                    {imageUrl && showOriginalImage && (
                        <div className="space-y-1">
                            <img
                                src={imageUrl}
                                alt={t.detail.originalProblem || "Original Problem"}
                                className="mx-auto max-h-96 max-w-full cursor-pointer rounded-lg border bg-white object-contain transition-opacity hover:opacity-90"
                                onClick={() => setViewerSrc(imageUrl)}
                            />
                            <p className="text-center text-xs text-muted-foreground">{t.detail.clickToEnlarge}</p>
                        </div>
                    )}
                </div>

                {!revealed ? (
                    <div className="flex justify-center">
                        <Button variant="outline" onClick={() => setRevealed(true)}>
                            <Eye className="mr-2 h-4 w-4" />
                            {t.review.sessionReveal}
                        </Button>
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div className="rounded-lg border bg-muted/40 p-4">
                            <h4 className="mb-1 font-semibold text-green-600">{t.practice.correctAnswer}</h4>
                            <MarkdownRenderer content={item.answerText} className="font-semibold" />
                        </div>
                        {item.analysis && (
                            <div className="rounded-lg border p-4">
                                <h4 className="mb-1 font-semibold">{t.practice.detailedAnalysis}</h4>
                                <MarkdownRenderer content={item.analysis} />
                            </div>
                        )}
                        {subQuestions.length > 0 ? (
                            <div className="space-y-3">
                                <SubQuestionResultEditor
                                    questions={subQuestions}
                                    value={subDraft.length > 0 ? subDraft : createSubQuestionResultDraft(subQuestions)}
                                    onChange={setSubDraft}
                                    disabled={saving}
                                    onGradeSub={async (subQuestionIndex, userAnswer) => {
                                        const graded = await apiClient.post<{ correct: boolean; reason: string }>("/api/practice/grade", {
                                            errorItemId: item.id,
                                            subQuestionIndex,
                                            userAnswer,
                                            language,
                                        }, { timeout: REVIEW_AI_TIMEOUT, recoverable: true });
                                        return graded;
                                    }}
                                />
                                <div className="flex justify-end">
                                    <Button onClick={() => void recordSubResults()} disabled={saving}>
                                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                                        {t.review.sessionSaveSubResults}
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <>
                                <div className="flex flex-col justify-center gap-2 sm:flex-row">
                                    <Button
                                        onClick={() => void record("correct")}
                                        disabled={saving}
                                        className="bg-green-600 hover:bg-green-700"
                                    >
                                        <CheckCircle className="mr-2 h-4 w-4" />
                                        {t.review.sessionCorrect}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        onClick={() => setWrongMode(true)}
                                        disabled={saving}
                                        className="border-red-300 text-red-600 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/40"
                                    >
                                        <XCircle className="mr-2 h-4 w-4" />
                                        {t.review.sessionWrong}
                                    </Button>
                                </div>
                                {wrongMode && (
                                    <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                                        <label htmlFor="review-wrong-reason" className="text-sm font-medium">
                                            {t.review.sessionReason}
                                        </label>
                                        <div className="flex flex-wrap gap-1.5" data-testid="review-quick-reasons">
                                            {t.review.quickReasons.map((chip) => (
                                                <Button
                                                    key={chip}
                                                    type="button"
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={saving}
                                                    data-testid="quick-reason-chip"
                                                    className="h-7 rounded-full px-2.5 text-xs"
                                                    onClick={() => {
                                                        setReason((prev) => {
                                                            const trimmed = prev.trim();
                                                            if (!trimmed) return chip;
                                                            if (trimmed.includes(chip)) return prev;
                                                            const sep = language === "zh" ? "、" : ", ";
                                                            return `${trimmed}${sep}${chip}`;
                                                        });
                                                    }}
                                                >
                                                    {chip}
                                                </Button>
                                            ))}
                                        </div>
                                        <Textarea
                                            id="review-wrong-reason"
                                            value={reason}
                                            onChange={(event) => setReason(event.target.value)}
                                            placeholder={t.review.sessionReasonPlaceholder}
                                            rows={3}
                                            disabled={saving}
                                        />
                                        <Button
                                            onClick={() => void record("wrong", reason.trim())}
                                            disabled={saving || !reason.trim()}
                                        >
                                            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                                            {t.review.sessionSaveWrong}
                                        </Button>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                )}

                {saveError && <p className="text-sm text-destructive">{saveError}</p>}
                {nextLoadError && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 p-3">
                        <p className="text-sm text-destructive">{nextLoadError}</p>
                        <Button variant="outline" size="sm" onClick={() => void retryNextPage()} disabled={loadingMore}>
                            {loadingMore ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                            {t.review.sessionRetry}
                        </Button>
                    </div>
                )}

                <div className="flex justify-end">
                    <Button variant="ghost" size="sm" onClick={() => goNext(index)} disabled={saving || loadingMore}>
                        <SkipForward className="mr-1.5 h-3.5 w-3.5" />
                        {t.review.sessionSkip}
                    </Button>
                </div>
                <ImageViewer src={viewerSrc} onClose={() => setViewerSrc(null)} />
            </CardContent>
        </Card>
    );
}
