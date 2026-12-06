"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { apiClient } from "@/lib/api-client";
import type { UserAccountCapabilities } from "@/lib/ai/account";

const EMPTY_CAPABILITIES: UserAccountCapabilities = {};

let cachedUserId: string | null = null;
let cachedValue: UserAccountCapabilities | null = null;
let inflightUserId: string | null = null;
let inflightPromise: Promise<UserAccountCapabilities> | null = null;

function fetchCapabilitiesOnce(userId: string): Promise<UserAccountCapabilities> {
    if (cachedUserId === userId && cachedValue !== null) {
        return Promise.resolve(cachedValue);
    }
    if (inflightUserId === userId && inflightPromise) {
        return inflightPromise;
    }

    inflightUserId = userId;
    const request = apiClient
        .get<UserAccountCapabilities>("/api/account/capabilities")
        .then((data) => {
            const normalized = data && typeof data === "object" ? data : EMPTY_CAPABILITIES;
            cachedUserId = userId;
            cachedValue = normalized;
            return normalized;
        })
        .catch(() => EMPTY_CAPABILITIES)
        .finally(() => {
            if (inflightPromise === request) {
                inflightPromise = null;
                inflightUserId = null;
            }
        });

    inflightPromise = request;
    return request;
}

/**
 * 读取当前登录用户的账号扩展能力（带按用户 ID 的内存缓存与并发去重）。
 * 未登录或接口失败时返回空对象 `{}`，不影响默认展示。
 */
export function useAccountCapabilities(): {
    capabilities: UserAccountCapabilities;
    loading: boolean;
} {
    const { data: session, status } = useSession();
    const userId = status === "authenticated" ? (session?.user?.id ?? session?.user?.email ?? "") : "";

    const initialCached = userId && cachedUserId === userId && cachedValue !== null ? cachedValue : null;
    const [capabilities, setCapabilities] = useState<UserAccountCapabilities>(initialCached ?? EMPTY_CAPABILITIES);
    const [loading, setLoading] = useState<boolean>(Boolean(userId) && initialCached === null);

    useEffect(() => {
        if (!userId) {
            cachedUserId = null;
            cachedValue = null;
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 登录态退出时同步清空本地能力状态
            setCapabilities(EMPTY_CAPABILITIES);
            setLoading(false);
            return;
        }

        if (cachedUserId === userId && cachedValue !== null) {
            setCapabilities(cachedValue);
            setLoading(false);
            return;
        }

        let cancelled = false;
        setLoading(true);
        void fetchCapabilitiesOnce(userId).then((data) => {
            if (!cancelled) {
                setCapabilities(data);
                setLoading(false);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [userId]);

    return { capabilities, loading };
}

/** 仅供测试重置缓存状态 */
export function resetAccountCapabilitiesCacheForTest(): void {
    cachedUserId = null;
    cachedValue = null;
    inflightUserId = null;
    inflightPromise = null;
}
