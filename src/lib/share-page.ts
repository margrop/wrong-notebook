import { getAndroidAppBridge } from "@/lib/android-app";
import { copyText } from "@/lib/clipboard";
import { toast } from "@/lib/feedback";

export interface SharePageOptions {
    /** 找不到页面标题时的回退标题 */
    fallbackTitle: string;
    /** 复制到剪贴板成功后的提示 */
    copiedMessage: string;
    /** 非安全上下文无法自动复制时，弹窗提示手动复制 */
    manualCopyPrompt: string;
}

export type SharePageResult = "android" | "web-share" | "cancelled" | "clipboard" | "prompt" | "unavailable";

function isAbortError(error: unknown): boolean {
    return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

/**
 * 分享当前页面或服务器地址：
 * 1. 安卓 App 内优先调用原生系统分享面板（Bridge.share）
 * 2. 支持 Web Share API 的浏览器调用 navigator.share
 * 3. 其余环境自动复制到剪贴板并提示，非 HTTPS 局域网退回手动复制框
 */
export async function shareCurrentPage({
    fallbackTitle,
    copiedMessage,
    manualCopyPrompt,
}: SharePageOptions): Promise<SharePageResult> {
    if (typeof window === "undefined") return "unavailable";

    const bridge = getAndroidAppBridge();
    const url = window.location.href || bridge?.getServerUrl?.() || "";
    if (!url) return "unavailable";

    const title = (typeof document !== "undefined" ? document.title.trim() : "") || fallbackTitle;

    if (bridge?.share) {
        try {
            bridge.share(title, "", url);
            return "android";
        } catch {
            // 早期桥接或调用异常时继续走 Web 分享 / 剪贴板复制回退
        }
    }

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
            await navigator.share({ title, url });
            return "web-share";
        } catch (error) {
            if (isAbortError(error)) return "cancelled";
        }
    }

    const copied = await copyText(url, (value) => {
        if (typeof window.prompt === "function") {
            window.prompt(manualCopyPrompt, value);
        }
    });
    if (copied) {
        toast.success(copiedMessage);
        return "clipboard";
    }
    return "prompt";
}
