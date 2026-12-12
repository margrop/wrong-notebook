"use client";

import { useSyncExternalStore } from "react";

const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

function subscribeMobileViewport(callback: () => void): () => void {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return () => undefined;
    }
    const media = window.matchMedia(MOBILE_MEDIA_QUERY);
    media.addEventListener("change", callback);
    return () => media.removeEventListener("change", callback);
}

function getMobileViewportSnapshot(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return false;
    }
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
}

/** 检测当前是否为手机窄屏（< 768px）；SSR 与不支持 matchMedia 的环境默认返回 false */
export function useMobileViewport(): boolean {
    return useSyncExternalStore(subscribeMobileViewport, getMobileViewportSnapshot, () => false);
}
