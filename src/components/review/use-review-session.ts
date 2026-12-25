"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants/pagination";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { draftToSubResultsPayload } from "@/components/sub-question-result-editor";
import type { SubQuestionResultDraft } from "@/components/sub-question-result-editor";
import type { DueReviewItem, PaginatedResponse, PracticeResult } from "@/types/api";

export interface UseReviewSessionOptions {
    limit?: number;
    initialItemId?: string | null;
    subjectId?: string;
}

/**
 * 顺序复习状态管理 Hook：负责分页拉取（支持 AbortController 取消）、
 * 切题重置、单问/多小问作答提交与下一页失败重试。
 */
export function useReviewSession({ limit, initialItemId, subjectId }: UseReviewSessionOptions) {
    const { t } = useLanguage();
    const [items, setItems] = useState<DueReviewItem[] | null>(null);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [loadingMore, setLoadingMore] = useState(false);
    const [nextLoadError, setNextLoadError] = useState<string | null>(null);
    const loadedPagesRef = useRef(0);
    const totalPagesRef = useRef(0);

    const [index, setIndex] = useState(0);
    const [revealed, setRevealed] = useState(false);
    const [wrongMode, setWrongMode] = useState(false);
    const [reason, setReason] = useState("");
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [completed, setCompleted] = useState(false);
    const [viewerSrc, setViewerSrc] = useState<string | null>(null);
    const [showOriginalImage, setShowOriginalImage] = useState(false);
    const [figureImageFailed, setFigureImageFailed] = useState(false);
    const [subDraft, setSubDraft] = useState<SubQuestionResultDraft[]>([]);
    const [reloadToken, setReloadToken] = useState(0);

    const sessionLoadFailedRef = useRef(t.review.sessionLoadFailed);
    useEffect(() => {
        sessionLoadFailedRef.current = t.review.sessionLoadFailed;
    }, [t.review.sessionLoadFailed]);

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        async function fetchFirstPage() {
            try {
                const pageSize = limit ?? DEFAULT_PAGE_SIZE;
                const subjectQuery = subjectId ? `&subjectId=${encodeURIComponent(subjectId)}` : "";
                const response = await apiClient.get<PaginatedResponse<DueReviewItem>>(
                    `/api/review/due?page=1&pageSize=${pageSize}${subjectQuery}`,
                    { signal: controller.signal },
                );
                let selectedItems = limit ? response.items.slice(0, limit) : response.items;
                let loadedPage = selectedItems.length > 0 ? 1 : 0;
                let totalPages = limit ? 1 : response.totalPages;
                let startIndex = initialItemId ? selectedItems.findIndex((entry) => entry.id === initialItemId) : 0;

                while (initialItemId && startIndex === -1 && loadedPage < totalPages) {
                    const nextPage = loadedPage + 1;
                    const nextResponse = await apiClient.get<PaginatedResponse<DueReviewItem>>(
                        `/api/review/due?page=${nextPage}&pageSize=${DEFAULT_PAGE_SIZE}${subjectQuery}`,
                        { signal: controller.signal },
                    );
                    loadedPage = nextPage;
                    totalPages = nextResponse.totalPages;
                    selectedItems = [...selectedItems, ...nextResponse.items];
                    startIndex = selectedItems.findIndex((entry) => entry.id === initialItemId);
                }

                if (!active) return;
                loadedPagesRef.current = loadedPage;
                totalPagesRef.current = totalPages;
                setItems(selectedItems);
                setTotal(limit ? Math.min(response.total, limit) : response.total);
                setIndex(startIndex >= 0 ? startIndex : 0);
                setCompleted(selectedItems.length === 0);
                setLoadError(null);
                setNextLoadError(null);
            } catch (error) {
                if (!active || controller.signal.aborted) return;
                frontendLogger.error("[ReviewSession]", "Failed to load due reviews", { error });
                setLoadError(sessionLoadFailedRef.current);
            } finally {
                if (active) setLoading(false);
            }
        }

        void fetchFirstPage();
        return () => {
            active = false;
            controller.abort();
        };
    }, [initialItemId, limit, subjectId, reloadToken]);

    const reload = useCallback(() => {
        setLoading(true);
        setLoadError(null);
        setNextLoadError(null);
        setReloadToken((n) => n + 1);
    }, []);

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
            setItems((prev) => [...(prev ?? []), ...response.items]);
            return true;
        } catch (error) {
            frontendLogger.error("[ReviewSession]", "Failed to load next review page", { error });
            setNextLoadError(sessionLoadFailedRef.current);
            return false;
        } finally {
            setLoadingMore(false);
        }
    }, [subjectId]);

    const resetQuestion = useCallback(() => {
        setRevealed(false);
        setWrongMode(false);
        setReason("");
        setSaveError(null);
        setSubDraft([]);
        setShowOriginalImage(false);
        setFigureImageFailed(false);
    }, []);

    const goNext = useCallback((currentIndex: number) => {
        resetQuestion();
        if (!items) return;
        if (currentIndex + 1 < items.length) {
            setIndex(currentIndex + 1);
            return;
        }
        if (loadedPagesRef.current < totalPagesRef.current) {
            void loadMore().then((loaded) => {
                if (loaded) setIndex(currentIndex + 1);
                else if (loadedPagesRef.current >= totalPagesRef.current) setCompleted(true);
            });
            return;
        }
        setCompleted(true);
    }, [items, loadMore, resetQuestion]);

    const retryNextPage = useCallback(async () => {
        if (await loadMore()) setIndex((prev) => prev + 1);
    }, [loadMore]);

    const recordSubResults = useCallback(async () => {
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
            frontendLogger.error("[ReviewSession]", "Failed to save review sub results", { error });
            setSaveError(t.review.sessionSaveFailed);
        } finally {
            setSaving(false);
        }
    }, [goNext, index, items, subDraft, t.review.sessionResultSaved, t.review.sessionSaveFailed, t.subQuestionResults.needAll]);

    const record = useCallback(async (result: PracticeResult, mistakeAnalysis?: string) => {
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
            frontendLogger.error("[ReviewSession]", "Failed to save review result", { error });
            setSaveError(t.review.sessionSaveFailed);
        } finally {
            setSaving(false);
        }
    }, [goNext, index, items, t.review.sessionCorrectSaved, t.review.sessionSaveFailed, t.review.sessionWrongSaved]);

    return {
        items,
        total,
        loading,
        loadError,
        loadingMore,
        nextLoadError,
        index,
        revealed,
        setRevealed,
        wrongMode,
        setWrongMode,
        reason,
        setReason,
        saving,
        saveError,
        completed,
        viewerSrc,
        setViewerSrc,
        showOriginalImage,
        setShowOriginalImage,
        figureImageFailed,
        setFigureImageFailed,
        subDraft,
        setSubDraft,
        reload,
        goNext,
        retryNextPage,
        recordSubResults,
        record,
    };
}
