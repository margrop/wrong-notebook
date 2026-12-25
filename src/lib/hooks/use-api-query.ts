"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { apiClient } from "@/lib/api-client";

export interface ApiQueryOptions<T> {
    /** 缓存保鲜时间（毫秒），默认 5000ms；0 表示每次挂载都重新验证 */
    staleTime?: number;
    /** 轮询间隔（毫秒），> 0 时按周期自动刷新 */
    refreshInterval?: number;
    /** 是否启用自动请求，默认 true */
    enabled?: boolean;
    /** 自定义拉取函数，默认走 apiClient.get(key) */
    fetcher?: (key: string, signal: AbortSignal) => Promise<T>;
    /** 缓存未命中时的初始值 */
    initialData?: T;
}

export interface ApiQueryResult<T> {
    data: T | undefined;
    error: unknown;
    isLoading: boolean;
    isValidating: boolean;
    mutate: (updater?: T | ((prev: T | undefined) => T | undefined), revalidate?: boolean) => Promise<T | undefined>;
    refetch: () => Promise<T | undefined>;
}

interface CacheEntry<T = unknown> {
    data: T | undefined;
    error: unknown;
    updatedAt: number;
    isValidating: boolean;
    hasFetched: boolean;
}

const DEFAULT_STALE_TIME_MS = 5000;

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<unknown>>();
const listeners = new Map<string, Set<() => void>>();

const EMPTY_ENTRY: CacheEntry<undefined> = Object.freeze({
    data: undefined,
    error: undefined,
    updatedAt: 0,
    isValidating: false,
    hasFetched: false,
});

function notify(key: string): void {
    const subs = listeners.get(key);
    if (!subs) return;
    for (const listener of subs) {
        listener();
    }
}

function subscribe(key: string, listener: () => void): () => void {
    let subs = listeners.get(key);
    if (!subs) {
        subs = new Set();
        listeners.set(key, subs);
    }
    subs.add(listener);
    return () => {
        subs?.delete(listener);
        if (subs && subs.size === 0) {
            listeners.delete(key);
        }
    };
}

function getSnapshot<T>(key: string | null): CacheEntry<T> {
    if (!key) return EMPTY_ENTRY as unknown as CacheEntry<T>;
    return (cache.get(key) as CacheEntry<T> | undefined) ?? (EMPTY_ENTRY as unknown as CacheEntry<T>);
}

async function runFetch<T>(
    key: string,
    fetcher: (k: string, signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
    force = false,
): Promise<T | undefined> {
    if (!force && inFlight.has(key)) {
        return inFlight.get(key) as Promise<T | undefined>;
    }

    const prev = cache.get(key);
    cache.set(key, {
        data: prev?.data,
        error: prev?.error,
        updatedAt: prev?.updatedAt ?? 0,
        isValidating: true,
        hasFetched: prev?.hasFetched ?? false,
    });
    notify(key);

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });

    const promise: Promise<T | undefined> = Promise.resolve().then(async () => {
        try {
            const data = await fetcher(key, controller.signal);
            if (controller.signal.aborted) return prev?.data as T | undefined;
            cache.set(key, {
                data,
                error: undefined,
                updatedAt: Date.now(),
                isValidating: false,
                hasFetched: true,
            });
            notify(key);
            return data;
        } catch (error) {
            if (controller.signal.aborted) {
                const current = cache.get(key);
                if (current) {
                    cache.set(key, { ...current, isValidating: false });
                    notify(key);
                }
                return prev?.data as T | undefined;
            }
            cache.set(key, {
                data: prev?.data,
                error,
                updatedAt: prev?.updatedAt ?? 0,
                isValidating: false,
                hasFetched: true,
            });
            notify(key);
            return undefined;
        } finally {
            signal?.removeEventListener("abort", onAbort);
            if (inFlight.get(key) === promise) {
                inFlight.delete(key);
            }
        }
    });

    inFlight.set(key, promise);
    return promise;
}

/** 按前缀或精确 key 失效客户端查询缓存 */
export function invalidateApiQuery(keyOrPrefix: string): void {
    for (const key of Array.from(cache.keys())) {
        if (key === keyOrPrefix || key.startsWith(keyOrPrefix)) {
            const entry = cache.get(key);
            if (entry) {
                cache.set(key, { ...entry, updatedAt: 0 });
                notify(key);
            }
        }
    }
}

/** 清空客户端查询缓存（用于单元测试隔离） */
export function clearApiQueryCache(): void {
    const keys = Array.from(cache.keys());
    cache.clear();
    inFlight.clear();
    for (const key of keys) {
        notify(key);
    }
}

const defaultFetcher = <T,>(url: string, signal: AbortSignal): Promise<T> =>
    apiClient.get<T>(url, { signal });

/**
 * 轻量 SWR 风格客户端服务端状态管理 Hook：
 * - 基于 useSyncExternalStore，避免手写 useEffect + setState 引发的 react-hooks/set-state-in-effect 告警；
 * - 内置内存缓存、并发请求去重、AbortController 竞态取消与定时轮询。
 */
export function useApiQuery<T>(
    key: string | null,
    options: ApiQueryOptions<T> = {},
): ApiQueryResult<T> {
    const {
        staleTime = DEFAULT_STALE_TIME_MS,
        refreshInterval = 0,
        enabled = true,
        fetcher = defaultFetcher,
        initialData,
    } = options;

    const fetcherRef = useRef(fetcher);
    useEffect(() => {
        fetcherRef.current = fetcher;
    }, [fetcher]);

    const activeKey = enabled ? key : null;

    const entry = useSyncExternalStore(
        useCallback(
            (onStoreChange) => (activeKey ? subscribe(activeKey, onStoreChange) : () => undefined),
            [activeKey],
        ),
        useCallback(() => getSnapshot<T>(activeKey), [activeKey]),
        useCallback(() => EMPTY_ENTRY as unknown as CacheEntry<T>, []),
    );

    useEffect(() => {
        if (!activeKey) return;
        const current = cache.get(activeKey);
        const isFresh = current?.hasFetched && !current.error && (Date.now() - current.updatedAt) < staleTime;
        if (isFresh) return;

        const controller = new AbortController();
        void runFetch<T>(activeKey, (k, sig) => fetcherRef.current(k, sig), controller.signal);
        return () => controller.abort();
    }, [activeKey, staleTime]);

    useEffect(() => {
        if (!activeKey || refreshInterval <= 0) return;
        const timer = setInterval(() => {
            void runFetch<T>(activeKey, (k, sig) => fetcherRef.current(k, sig), undefined, true);
        }, refreshInterval);
        return () => clearInterval(timer);
    }, [activeKey, refreshInterval]);

    const refetch = useCallback(async () => {
        if (!activeKey) return undefined;
        return runFetch<T>(activeKey, (k, sig) => fetcherRef.current(k, sig), undefined, true);
    }, [activeKey]);

    const mutate = useCallback(
        async (updater?: T | ((prev: T | undefined) => T | undefined), revalidate = false) => {
            if (!activeKey) return undefined;
            if (updater !== undefined) {
                const prev = cache.get(activeKey)?.data as T | undefined;
                const next = typeof updater === "function"
                    ? (updater as (p: T | undefined) => T | undefined)(prev)
                    : updater;
                cache.set(activeKey, {
                    data: next,
                    error: undefined,
                    updatedAt: Date.now(),
                    isValidating: false,
                    hasFetched: true,
                });
                notify(activeKey);
                if (!revalidate) return next;
            }
            return runFetch<T>(activeKey, (k, sig) => fetcherRef.current(k, sig), undefined, true);
        },
        [activeKey],
    );

    const data = entry.data !== undefined ? entry.data : initialData;
    const isLoading = Boolean(activeKey) && !entry.hasFetched && data === undefined;

    return {
        data,
        error: entry.error,
        isLoading,
        isValidating: entry.isValidating,
        mutate,
        refetch,
    };
}
