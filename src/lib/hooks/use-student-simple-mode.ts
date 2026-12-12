"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useSession } from "next-auth/react";

export const STUDENT_ADVANCED_TOOLS_STORAGE_KEY = "student-advanced-tools";

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    if (typeof window !== "undefined") {
        window.addEventListener("storage", listener);
    }
    return () => {
        listeners.delete(listener);
        if (typeof window !== "undefined") {
            window.removeEventListener("storage", listener);
        }
    };
}

function readAdvancedTools(): boolean {
    if (typeof window === "undefined") return false;
    try {
        return localStorage.getItem(STUDENT_ADVANCED_TOOLS_STORAGE_KEY) === "true";
    } catch {
        return false;
    }
}

export function setStudentAdvancedTools(enabled: boolean): void {
    if (typeof window !== "undefined") {
        try {
            localStorage.setItem(STUDENT_ADVANCED_TOOLS_STORAGE_KEY, enabled ? "true" : "false");
        } catch {
            // 存储不可用时忽略持久化错误
        }
    }
    listeners.forEach((listener) => listener());
}

/**
 * 学生账号极简学习模式：
 * 普通学生账号（role !== "admin"）默认开启极简模式，隐藏管理与运维类按钮；
 * 可在设置页按需打开「高级整理工具」恢复完整界面。
 */
export function useStudentSimpleMode() {
    let session: ReturnType<typeof useSession>["data"] = null;
    let status: ReturnType<typeof useSession>["status"] = "unauthenticated";
    try {
        const res = useSession();
        session = res?.data ?? null;
        status = res?.status ?? "unauthenticated";
    } catch {
        // 未包裹 SessionProvider 的独立渲染环境降级为非极简模式
    }
    const advancedToolsEnabled = useSyncExternalStore(subscribe, readAdvancedTools, () => false);
    const isStudent = status === "authenticated" && session?.user?.role !== "admin";
    const isSimpleMode = isStudent && !advancedToolsEnabled;

    const setAdvancedToolsEnabled = useCallback((enabled: boolean) => {
        setStudentAdvancedTools(enabled);
    }, []);

    return {
        isStudent,
        advancedToolsEnabled,
        isSimpleMode,
        setAdvancedToolsEnabled,
    };
}
