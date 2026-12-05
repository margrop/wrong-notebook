"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiClient } from "@/lib/api-client";
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_STORAGE_KEY, parsePageSizeOption } from "@/lib/constants/pagination";
import { buildErrorListParams } from "@/lib/error-list/error-list-filters";
import {
    LIST_POSITION_ALL_SCOPE,
    listPositionKey,
    readListPosition,
    writeListPosition,
} from "@/lib/error-list/list-position";
import { writeReviewQueue } from "@/lib/navigation/review-queue";
import { scheduleReturnScroll, useReturnHighlight, useThrottledScrollSaver } from "@/lib/hooks/use-list-return-position";
import type { RestoreTarget } from "@/lib/hooks/use-list-return-position";
import { frontendLogger } from "@/lib/frontend-logger";
import type { ErrorListFilters } from "@/lib/error-list/error-list-filters";
import type { MasteryStatus } from "@/lib/mastery-status";
import type { ErrorItemSummary, PaginatedResponse } from "@/types/api";

interface UseErrorListPositionOptions {
    subjectId?: string;
    /** 首次进入时的初始筛选（由外层从 URL 解析后传入），有值时不再恢复本地位置 */
    initialMastery?: MasteryStatus;
    initialTag?: string;
    /** 当前列表请求筛选 */
    filters: ErrorListFilters;
    /** 恢复本地位置时应用保存的筛选；由筛选 Hook 提供 */
    applyFilters: (next: ErrorListFilters) => void;
    /** 进入详情前的返回地址 */
    pathname: string;
}

/**
 * 错题列表的分页与返回位置恢复：列表数据请求、页码/每页条数、本地位置读写、
 * 节流滚动保存、锚点定位与高亮、打开详情前落盘。
 */
export function useErrorListPosition({ subjectId, initialMastery, initialTag, filters, applyFilters, pathname }: UseErrorListPositionOptions) {
    const [items, setItems] = useState<ErrorItemSummary[]>([]);
    const [loading, setLoading] = useState(true);
    /** 请求失败时展示错误与重试，避免把空列表误当成「暂无错题」 */
    const [loadError, setLoadError] = useState(false);
    const [total, setTotal] = useState(0);
    const [totalPages, setTotalPages] = useState(0);
    // 分页状态
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(() => {
        if (typeof window === "undefined") return DEFAULT_PAGE_SIZE;
        try {
            return parsePageSizeOption(window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY)) ?? DEFAULT_PAGE_SIZE;
        } catch {
            return DEFAULT_PAGE_SIZE;
        }
    });
    /** 返回列表后待恢复的锚点/滚动位置；null 表示无需恢复 */
    const pendingRestoreRef = useRef<RestoreTarget | null>(null);
    /** 恢复位置引起的筛选变化不重置页码；普通筛选变化仍回到第一页 */
    const restoringPositionRef = useRef(false);
    /** 已完成本地位置读取后才允许发起请求与写回存储，避免首轮发无效第 1 页请求或把 scrollY=0 覆写进去 */
    const [positionHydrated, setPositionHydrated] = useState(false);
    /** 最近一次点击进入详情的题目 ID，用于滚动保存时保留锚点 */
    const lastItemIdRef = useRef<string | undefined>(undefined);
    /** 请求递增序号：丢弃过期响应，避免竞态下提前消费滚动恢复标记 */
    const fetchSeqRef = useRef(0);
    const { highlightedId, triggerHighlight } = useReturnHighlight();
    const hasInitialUrlFilters = Boolean(initialMastery || initialTag);
    const scopeKey = useMemo(() => listPositionKey(subjectId ?? LIST_POSITION_ALL_SCOPE), [subjectId]);

    // 卸载时用 ref 取最新的页码与筛选，避免 cleanup 捕获旧值
    const filtersRef = useRef(filters);
    const pageRef = useRef(page);
    useEffect(() => {
        filtersRef.current = filters;
        pageRef.current = page;
    }, [filters, page]);

    // 返回列表时恢复上次的筛选、页码、锚点题目与滚动位置
    useEffect(() => {
        if (typeof window === "undefined") return;
        if (!hasInitialUrlFilters) {
            const saved = readListPosition(window.sessionStorage, scopeKey);
            if (saved) {
                lastItemIdRef.current = saved.itemId;
                if (saved.itemId || saved.scrollY > 0) {
                    pendingRestoreRef.current = { itemId: saved.itemId, scrollY: saved.scrollY };
                }
                restoringPositionRef.current = true;
                // 恢复上次浏览位置；数据请求在恢复后的筛选与页码上执行
                applyFilters(saved.filters);
                // eslint-disable-next-line react-hooks/set-state-in-effect -- 恢复保存的页码，避免首轮请求第 1 页
                setPage(saved.page);
            }
        }
        setPositionHydrated(true);
    }, [scopeKey, applyFilters, hasInitialUrlFilters]);

    // 滚动时节流保存当前位置，不再依赖易被路由重置归零的 unmount cleanup
    useThrottledScrollSaver(positionHydrated && !loading, (scrollY) => {
        if (pendingRestoreRef.current !== null) return;
        writeListPosition(window.sessionStorage, scopeKey, {
            page: pageRef.current,
            scrollY,
            filters: filtersRef.current,
            itemId: lastItemIdRef.current,
        });
    });

    // 恢复完成后，页码或筛选变化时立即记录（并清除旧页的题目锚点），避免误写恢复前的 scrollY=0
    const prevSavedStateRef = useRef<{ page: number; filters: ErrorListFilters } | null>(null);
    useEffect(() => {
        if (typeof window === "undefined" || !positionHydrated) return;
        if (pendingRestoreRef.current !== null) {
            prevSavedStateRef.current = { page, filters };
            return;
        }
        const prev = prevSavedStateRef.current;
        const changed = prev !== null && (prev.page !== page || prev.filters !== filters);
        prevSavedStateRef.current = { page, filters };
        if (changed) {
            lastItemIdRef.current = undefined;
            writeListPosition(window.sessionStorage, scopeKey, { page, scrollY: window.scrollY, filters });
        }
    }, [page, filters, scopeKey, positionHydrated]);

    const fetchItems = useCallback(async () => {
        const seq = ++fetchSeqRef.current;
        setLoading(true);
        setLoadError(false);
        try {
            const params = buildErrorListParams(filters);
            params.append("page", page.toString());
            params.append("pageSize", pageSize.toString());
            const response = await apiClient.get<PaginatedResponse<ErrorItemSummary>>(`/api/error-items/list?${params.toString()}`);
            if (seq !== fetchSeqRef.current) return;
            setItems(response.items);
            setTotal(response.total);
            setTotalPages(response.totalPages);
        } catch (error) {
            if (seq !== fetchSeqRef.current) return;
            setLoadError(true);
            frontendLogger.error('[ErrorList]', 'Failed to fetch error items', { error });
        } finally {
            if (seq === fetchSeqRef.current) {
                setLoading(false);
            }
        }
    }, [filters, page, pageSize]);

    // 点击卡片进入详情前同步落盘锚点题目 ID 与连续核对队列
    const handleOpenDetail = useCallback((itemId: string) => {
        if (typeof window === "undefined") return;
        lastItemIdRef.current = itemId;
        writeListPosition(window.sessionStorage, scopeKey, {
            page: pageRef.current,
            scrollY: window.scrollY,
            filters: filtersRef.current,
            itemId,
        });
        writeReviewQueue(window.sessionStorage, {
            kind: "error-item",
            returnHref: pathname,
            positionKey: scopeKey,
            ids: items.map((entry) => entry.id),
        });
    }, [items, pathname, scopeKey]);

    // 目标页数据加载完成后恢复锚点题目位置并高亮提示；找不到题目时降级回滚到 scrollY
    useEffect(() => {
        if (!positionHydrated || loading || pendingRestoreRef.current === null) return;
        const target = pendingRestoreRef.current;
        pendingRestoreRef.current = null;
        return scheduleReturnScroll(target, triggerHighlight);
    }, [positionHydrated, loading, items, triggerHighlight]);

    // 追踪筛选条件是否变化（用于判断是否需要重置页码）
    const prevFiltersRef = useRef(filters);

    useEffect(() => {
        if (!positionHydrated) return;
        const filtersChanged = prevFiltersRef.current !== filters;
        prevFiltersRef.current = filters;

        if (filtersChanged) {
            if (page !== 1) {
                if (restoringPositionRef.current) {
                    // 恢复上次位置时保留页码，只清除标记；后续普通筛选变化仍会重置
                    restoringPositionRef.current = false;
                } else {
                    // 筛选条件变化且不在第一页，重置到第一页（会再次触发此 effect）
                    setPage(1);
                    return;
                }
            } else {
                // 恢复的筛选已生效且页码为 1，清除标记，之后普通筛选变化照常重置
                restoringPositionRef.current = false;
            }
        }

        fetchItems();
    }, [page, filters, fetchItems, positionHydrated]);

    const resetPage = useCallback(() => setPage(1), []);

    const changePageSize = (value: number) => {
        setPageSize(value);
        setPage(1);
        try {
            window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, String(value));
        } catch {
            // 无痕模式等无法写入时只在本次生效
        }
    };

    return {
        items,
        loading,
        loadError,
        total,
        totalPages,
        page,
        setPage,
        pageSize,
        changePageSize,
        fetchItems,
        highlightedId,
        handleOpenDetail,
        resetPage,
    };
}

/** 分页与返回位置 Hook 返回的列表数据、分页状态与定位操作 */
export interface UseErrorListPositionResult {
    items: ErrorItemSummary[];
    loading: boolean;
    loadError: boolean;
    total: number;
    totalPages: number;
    page: number;
    setPage: (value: number) => void;
    pageSize: number;
    changePageSize: (value: number) => void;
    fetchItems: () => Promise<void>;
    highlightedId: string | null;
    handleOpenDetail: (itemId: string) => void;
    resetPage: () => void;
}
