"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useSession } from "next-auth/react";
import type { UserAccountCapabilities } from "@/lib/ai/account";
import { apiClient } from "@/lib/api-client";
import { navigateAfterViewAsChange } from "@/lib/admin-view-as";
import { frontendLogger } from "@/lib/frontend-logger";

export interface ViewAsTarget {
    id: string;
    name: string | null;
    email: string;
}

interface AdminViewAsContextValue {
    /** 当前管理员正在查看的目标学生账号；未处于查看模式时为 null */
    viewingAs: ViewAsTarget | null;
    /** 切换身份成功后立即写入会话级状态（Context + sessionStorage），触发顶部横幅常驻 */
    setViewingAs: (target: ViewAsTarget | null) => void;
    /** 调用后端 view-as 接口切换到目标账号并同步会话级状态 */
    switchViewingAs: (userId: string, fallback?: ViewAsTarget) => Promise<ViewAsTarget>;
    /** 点击「退出查看」时调用，清除服务端 cookie 与会话级状态 */
    exitViewingAs: () => Promise<void>;
    exiting: boolean;
}

const STORAGE_KEY = "admin-view-as-target";

const AdminViewAsContext = createContext<AdminViewAsContextValue>({
    viewingAs: null,
    setViewingAs: () => undefined,
    switchViewingAs: async (_userId, fallback) => fallback ?? { id: _userId, name: null, email: "" },
    exitViewingAs: async () => undefined,
    exiting: false,
});

function readStoredTarget(): ViewAsTarget | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.sessionStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<ViewAsTarget> | null;
        if (parsed && typeof parsed.id === "string" && typeof parsed.email === "string") {
            return {
                id: parsed.id,
                name: typeof parsed.name === "string" ? parsed.name : null,
                email: parsed.email,
            };
        }
    } catch {
        // 隐私模式或存储损坏时忽略，由服务端对齐兜底
    }
    return null;
}

function writeStoredTarget(target: ViewAsTarget | null) {
    if (typeof window === "undefined") return;
    try {
        if (target) {
            window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(target));
        } else {
            window.sessionStorage.removeItem(STORAGE_KEY);
        }
    } catch {
        // 忽略存储不可用异常
    }
}

/**
 * 管理员 view-as 会话级状态：
 * - 切换身份时由调用方直接写入 viewingAs，横幅立即出现且不依赖路由切换重新取数；
 * - 同步写入 sessionStorage，整页跳转（如从设置弹窗切换）首屏也能立即恢复；
 * - 仅在管理员会话首次就绪时与服务端 cookie 对齐一次，普通导航/返回均不清除。
 */
export function AdminViewAsProvider({ children }: { children: ReactNode }) {
    const { data: session, status } = useSession();
    const isAdmin = session?.user?.role === "admin";
    const [viewingAs, setViewingAsState] = useState<ViewAsTarget | null>(null);
    const [exiting, setExiting] = useState(false);
    // 记录本地是否已主动变更过状态，避免首次异步对齐的旧响应覆盖刚切换的新身份
    const mutationVersionRef = useRef(0);
    const syncedUserIdRef = useRef<string | null>(null);

    const setViewingAs = useCallback((target: ViewAsTarget | null) => {
        mutationVersionRef.current += 1;
        writeStoredTarget(target);
        setViewingAsState(target);
    }, []);

    // 客户端挂载后立即从 sessionStorage 恢复，避免整页跳转首屏闪空
    useEffect(() => {
        const stored = readStoredTarget();
        if (stored) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 客户端首帧从 sessionStorage 同步恢复会话级 view-as 状态
            setViewingAsState(stored);
        }
    }, []);

    // 登出或非管理员账号时清理残留的本地状态
    useEffect(() => {
        if (status === "loading") return;
        if (status === "unauthenticated" || !isAdmin) {
            syncedUserIdRef.current = null;
            writeStoredTarget(null);
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 会话切换为未登录或普通账号时重置管理员视角状态
            setViewingAsState(null);
            return;
        }
        const adminId = session?.user?.id ?? "admin";
        if (syncedUserIdRef.current === adminId) return;
        syncedUserIdRef.current = adminId;

        const versionAtStart = mutationVersionRef.current;
        apiClient.get<{ target: ViewAsTarget | null }>("/api/admin/view-as")
            .then((data) => {
                if (mutationVersionRef.current !== versionAtStart) return;
                writeStoredTarget(data.target);
                setViewingAsState(data.target);
            })
            .catch((error) => frontendLogger.warn("[AdminViewAs]", "Failed to sync view-as state", { error }));
    }, [isAdmin, session?.user?.id, status]);

    const switchViewingAs = useCallback(async (userId: string, fallback?: ViewAsTarget): Promise<ViewAsTarget> => {
        const response = await apiClient.post<{ target?: ViewAsTarget }>("/api/admin/view-as", { userId });
        const resolved = response.target ?? fallback;
        if (!resolved) {
            throw new Error("Missing view-as target");
        }
        setViewingAs(resolved);
        return resolved;
    }, [setViewingAs]);

    const exitViewingAs = useCallback(async () => {
        setExiting(true);
        try {
            await apiClient.delete("/api/admin/view-as");
            setViewingAs(null);
            navigateAfterViewAsChange();
        } catch (error) {
            frontendLogger.error("[AdminViewAs]", "Failed to exit view-as mode", { error });
            setExiting(false);
            throw error;
        }
    }, [setViewingAs]);

    return (
        <AdminViewAsContext.Provider value={{ viewingAs, setViewingAs, switchViewingAs, exitViewingAs, exiting }}>
            {children}
        </AdminViewAsContext.Provider>
    );
}

export function useAdminViewAs() {
    return useContext(AdminViewAsContext);
}

export type ViewAsDelegation = UserAccountCapabilities["viewAs"];

/** 扩展账号沿用相同的切换与退出交互，目标由服务端能力接口确认。 */
export function useAccountViewAs(delegation: ViewAsDelegation) {
    const admin = useAdminViewAs();
    const [exiting, setExiting] = useState(false);
    if (!delegation) return admin;
    const { endpoint, target } = delegation;
    return {
        viewingAs: target,
        exiting,
        async switchViewingAs(userId: string) {
            const result = await apiClient.post<{ target: ViewAsTarget }>(endpoint, { userId });
            return result.target;
        },
        async exitViewingAs() {
            setExiting(true);
            try {
                await apiClient.delete(endpoint);
                navigateAfterViewAsChange();
            } catch (error) {
                frontendLogger.error("[ViewAs]", "Failed to exit", { error });
                setExiting(false);
            }
        },
    };
}
