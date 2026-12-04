"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    readSimpleListPosition,
    simpleListPositionKey,
    writeSimpleListPosition,
} from "@/lib/navigation/list-return-position";

/** 返回列表后高亮提示刚操作过的条目的时长（毫秒） */
export const RETURN_HIGHLIGHT_DURATION_MS = 1800;
/** 二次校准延时：等 content-visibility: auto 与懒加载图片撑开高度后再微调一次 */
const SCROLL_SETTLE_MS = 120;
/** 滚动监听节流间隔 */
const SCROLL_THROTTLE_MS = 200;

export interface RestoreTarget {
    itemId?: string;
    scrollY: number;
}

/** 查找带 data-return-item-id 的列表项，避免在选择器里拼接未转义的 ID */
export function findReturnAnchorElement(itemId: string): HTMLElement | null {
    if (typeof document === "undefined" || !itemId) return null;
    const nodes = document.querySelectorAll<HTMLElement>("[data-return-item-id]");
    for (const node of nodes) {
        if (node.dataset.returnItemId === itemId) return node;
    }
    return null;
}

/**
 * 执行一次返回定位：优先滚到目标条目正中，找不到条目（如已删除或被筛选隐藏）时降级到像素位置。
 * 返回是否命中了条目锚点，供调用方决定是否触发高亮提示。
 */
export function scrollToReturnTarget(target: RestoreTarget): boolean {
    if (typeof window === "undefined") return false;
    if (target.itemId) {
        const element = findReturnAnchorElement(target.itemId);
        if (element) {
            try {
                element.scrollIntoView({ block: "center", behavior: "instant" });
            } catch {
                element.scrollIntoView({ block: "center" });
            }
            return true;
        }
    }
    if (target.scrollY > 0) {
        window.scrollTo(0, target.scrollY);
    }
    return false;
}

/**
 * 安排返回定位 + 二次布局校准：用户若在此期间主动滚动（滚轮/触摸），则取消二次校准避免抢滚。
 * 返回清理函数。
 */
export function scheduleReturnScroll(
    target: RestoreTarget,
    onHighlight?: (itemId: string) => void,
): () => void {
    let userInteracted = false;
    let settleTimer: number | null = null;
    const markInteracted = () => {
        userInteracted = true;
    };

    window.addEventListener("wheel", markInteracted, { passive: true, once: true });
    window.addEventListener("touchstart", markInteracted, { passive: true, once: true });

    const frame = requestAnimationFrame(() => {
        const matched = scrollToReturnTarget(target);
        if (matched && target.itemId) {
            onHighlight?.(target.itemId);
        }
        settleTimer = window.setTimeout(() => {
            if (!userInteracted) {
                scrollToReturnTarget(target);
            }
        }, SCROLL_SETTLE_MS);
    });

    return () => {
        cancelAnimationFrame(frame);
        if (settleTimer !== null) window.clearTimeout(settleTimer);
        window.removeEventListener("wheel", markInteracted);
        window.removeEventListener("touchstart", markInteracted);
    };
}

/**
 * 节流监听窗口滚动，持续回调当前 scrollY（仅在页面未卸载且有实际滚动时触发）。
 */
export function useThrottledScrollSaver(enabled: boolean, onSave: (scrollY: number) => void) {
    const onSaveRef = useRef(onSave);
    useEffect(() => {
        onSaveRef.current = onSave;
    }, [onSave]);

    useEffect(() => {
        if (!enabled || typeof window === "undefined") return;
        let timer: number | null = null;
        const handleScroll = () => {
            if (timer !== null) return;
            timer = window.setTimeout(() => {
                timer = null;
                onSaveRef.current(window.scrollY);
            }, SCROLL_THROTTLE_MS);
        };
        window.addEventListener("scroll", handleScroll, { passive: true });
        return () => {
            window.removeEventListener("scroll", handleScroll);
            if (timer !== null) window.clearTimeout(timer);
        };
    }, [enabled]);
}

/**
 * 返回后高亮提示状态：触发高亮并在短暂时间后自动清除。
 */
export function useReturnHighlight() {
    const [highlightedId, setHighlightedId] = useState<string | null>(null);
    const timerRef = useRef<number | null>(null);

    const triggerHighlight = useCallback((itemId: string) => {
        setHighlightedId(itemId);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
            timerRef.current = null;
            setHighlightedId(null);
        }, RETURN_HIGHLIGHT_DURATION_MS);
    }, []);

    useEffect(() => () => {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    }, []);

    return { highlightedId, triggerHighlight };
}

/**
 * 通用列表返回位置恢复 Hook：供导入批次页、识别任务页等使用。
 * - ready 为 true 时自动尝试恢复上次的条目锚点或滚动位置
 * - recordNavigation(itemId) 在点击条目跳转前立即记录锚点与当前 scrollY
 */
export function useSimpleListReturnPosition(
    scope: string,
    ready: boolean,
    options?: { filter?: string; onRestoreFilter?: (filter: string) => void },
) {
    const storageKey = simpleListPositionKey(scope);
    const pendingRestoreRef = useRef<RestoreTarget | null>(null);
    const lastItemIdRef = useRef<string | undefined>(undefined);
    const filterRef = useRef(options?.filter);
    const onRestoreFilterRef = useRef(options?.onRestoreFilter);
    const { highlightedId, triggerHighlight } = useReturnHighlight();
    const [hydrated, setHydrated] = useState(false);

    useEffect(() => {
        filterRef.current = options?.filter;
        onRestoreFilterRef.current = options?.onRestoreFilter;
    }, [options?.filter, options?.onRestoreFilter]);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const saved = readSimpleListPosition(window.sessionStorage, storageKey);
        if (saved) {
            lastItemIdRef.current = saved.itemId;
            if (saved.filter && onRestoreFilterRef.current) {
                onRestoreFilterRef.current(saved.filter);
            }
            if (saved.itemId || saved.scrollY > 0) {
                pendingRestoreRef.current = { itemId: saved.itemId, scrollY: saved.scrollY };
            }
        }
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 客户端挂载后读取 sessionStorage 恢复上次位置
        setHydrated(true);
    }, [storageKey]);

    useEffect(() => {
        if (!hydrated || !ready || !pendingRestoreRef.current) return;
        const target = pendingRestoreRef.current;
        pendingRestoreRef.current = null;
        return scheduleReturnScroll(target, triggerHighlight);
    }, [hydrated, ready, triggerHighlight]);

    const saveCurrentPosition = useCallback((scrollY: number, itemId?: string) => {
        if (typeof window === "undefined") return;
        if (itemId !== undefined) lastItemIdRef.current = itemId;
        writeSimpleListPosition(window.sessionStorage, storageKey, {
            scrollY,
            itemId: lastItemIdRef.current,
            filter: filterRef.current,
        });
    }, [storageKey]);

    useThrottledScrollSaver(hydrated && ready, (scrollY) => saveCurrentPosition(scrollY));

    const recordNavigation = useCallback((itemId: string) => {
        const scrollY = typeof window !== "undefined" ? window.scrollY : 0;
        saveCurrentPosition(scrollY, itemId);
    }, [saveCurrentPosition]);

    const recordFilter = useCallback((filter: string) => {
        filterRef.current = filter;
        if (typeof window === "undefined") return;
        writeSimpleListPosition(window.sessionStorage, storageKey, {
            scrollY: window.scrollY,
            itemId: lastItemIdRef.current,
            filter,
        });
    }, [storageKey]);

    return {
        storageKey,
        highlightedId,
        recordNavigation,
        recordFilter,
    };
}
