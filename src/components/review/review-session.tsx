"use client";

import { CheckCircle, EyeOff, ExternalLink, Image as ImageIcon, Loader2, SkipForward } from "lucide-react";
import Link from "next/link";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { ImageViewer } from "@/components/error-detail/image-viewer";
import { QuestionFigure } from "@/components/question-figure";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { parseSubQuestions } from "@/lib/question/sub-questions";
import { useReviewSession } from "./use-review-session";
import { ReviewAnswerPanel } from "./review-answer-panel";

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
    const { t } = useLanguage();
    const session = useReviewSession({ limit, initialItemId, subjectId });

    if (session.loading) {
        return (
            <div className="flex justify-center py-12">
                <Loader2 className="h-7 w-7 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (session.loadError) {
        return (
            <Card className="border-destructive/30">
                <CardContent className="pt-6 space-y-3 text-center">
                    <p className="text-sm text-destructive">{session.loadError}</p>
                    <Button variant="outline" onClick={session.reload}>{t.review.sessionRetry}</Button>
                </CardContent>
            </Card>
        );
    }

    if (!session.items || session.completed) {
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

    const item = session.items[session.index];
    const subQuestions = parseSubQuestions(item.subQuestions);
    const progress = t.review.sessionProgress
        .replace("{current}", String(session.index + 1))
        .replace("{total}", String(session.total || session.items.length));
    const version = new Date(item.updatedAt).getTime();
    const imageUrl = item.hasOriginalImage
        ? `/api/error-items/${encodeURIComponent(item.id)}/image?v=${version}`
        : null;
    const figureImageUrl = `/api/error-items/${encodeURIComponent(item.id)}/image?kind=figure&v=${version}`;
    const preferSvgFigure = !!item.figureSvg && item.figureSource !== "image" && item.figureSource !== "upload";
    const showFigureImage = !preferSvgFigure && (item.hasFigure || item.figureSource === "image" || item.figureSource === "upload") && !session.figureImageFailed;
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
                        {session.loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                    </span>
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="space-y-2">
                    <MarkdownRenderer content={item.questionText} className="font-medium" />
                    {preferSvgFigure && (
                        <QuestionFigure svg={item.figureSvg} scale={item.figureScale} align={item.figureAlign} />
                    )}
                    {showFigureImage && (
                        <figure className="question-figure my-3">
                            <img
                                src={figureImageUrl}
                                alt={t.figure.alt}
                                className="mx-auto block max-h-96 max-w-full cursor-pointer rounded border bg-white object-contain p-2"
                                onClick={() => session.setViewerSrc(figureImageUrl)}
                                onError={() => session.setFigureImageFailed(true)}
                            />
                        </figure>
                    )}
                    {!item.questionText && !preferSvgFigure && !showFigureImage && imageUrl && (
                        <img
                            src={imageUrl}
                            alt={t.detail.originalProblem || "Original Problem"}
                            className="mx-auto max-h-96 max-w-full cursor-pointer rounded border bg-white object-contain"
                            onClick={() => session.setViewerSrc(imageUrl)}
                        />
                    )}
                    {!item.questionText && !imageUrl && (
                        <p className="text-sm text-muted-foreground italic">{t.review.sessionNoQuestion}</p>
                    )}
                </div>

                <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        {imageUrl && (
                            <Button variant="outline" size="sm" onClick={() => session.setShowOriginalImage((prev) => !prev)}>
                                {session.showOriginalImage ? <EyeOff className="mr-1.5 h-4 w-4" /> : <ImageIcon className="mr-1.5 h-4 w-4" />}
                                {session.showOriginalImage ? t.replaceImage.hide : t.replaceImage.view}
                            </Button>
                        )}
                        <Link href={detailHref}>
                            <Button variant="outline" size="sm">
                                <ExternalLink className="mr-1.5 h-4 w-4" />
                                {t.practice.viewOriginal}
                            </Button>
                        </Link>
                    </div>
                    {imageUrl && session.showOriginalImage && (
                        <div className="space-y-1">
                            <img
                                src={imageUrl}
                                alt={t.detail.originalProblem || "Original Problem"}
                                className="mx-auto max-h-96 max-w-full cursor-pointer rounded-lg border bg-white object-contain transition-opacity hover:opacity-90"
                                onClick={() => session.setViewerSrc(imageUrl)}
                            />
                            <p className="text-center text-xs text-muted-foreground">{t.detail.clickToEnlarge}</p>
                        </div>
                    )}
                </div>

                <ReviewAnswerPanel
                    item={item}
                    subQuestions={subQuestions}
                    revealed={session.revealed}
                    onReveal={() => session.setRevealed(true)}
                    wrongMode={session.wrongMode}
                    onEnterWrongMode={() => session.setWrongMode(true)}
                    reason={session.reason}
                    onReasonChange={session.setReason}
                    saving={session.saving}
                    subDraft={session.subDraft}
                    onSubDraftChange={session.setSubDraft}
                    onRecord={(res, analysis) => void session.record(res, analysis)}
                    onRecordSubResults={() => void session.recordSubResults()}
                />

                {session.saveError && <p className="text-sm text-destructive">{session.saveError}</p>}
                {session.nextLoadError && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 p-3">
                        <p className="text-sm text-destructive">{session.nextLoadError}</p>
                        <Button variant="outline" size="sm" onClick={() => void session.retryNextPage()} disabled={session.loadingMore}>
                            {session.loadingMore ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                            {t.review.sessionRetry}
                        </Button>
                    </div>
                )}

                <div className="flex justify-end">
                    <Button variant="ghost" size="sm" onClick={() => session.goNext(session.index)} disabled={session.saving || session.loadingMore}>
                        <SkipForward className="mr-1.5 h-3.5 w-3.5" />
                        {t.review.sessionSkip}
                    </Button>
                </div>
                <ImageViewer src={session.viewerSrc} onClose={() => session.setViewerSrc(null)} />
            </CardContent>
        </Card>
    );
}
