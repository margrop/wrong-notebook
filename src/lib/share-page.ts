import { getAndroidAppBridge } from "@/lib/android-app";
import { copyText } from "@/lib/clipboard";
import { toast } from "@/lib/feedback";

export interface WeChatShareGuidePayload {
    url: string;
    title: string;
    copied: boolean;
}

export interface ManualCopySharePayload {
    url: string;
    title: string;
}

export interface SharePageOptions {
    /** 找不到页面标题时的回退标题 */
    fallbackTitle: string;
    /** 复制到剪贴板成功后的提示 */
    copiedMessage: string;
    /** 非安全上下文无法自动复制时，弹窗提示手动复制 */
    manualCopyPrompt: string;
    /** 微信浏览器无法直接拉起分享面板时，若未传 onWeChatGuide 则显示此提示 */
    wechatGuideMessage?: string;
    /** 微信浏览器内置分享引导回调（如展示右上角「···」引导浮层） */
    onWeChatGuide?: (payload: WeChatShareGuidePayload) => void;
    /** 系统分享与自动复制均不可用时，展示内置全选复制弹窗替代原生 window.prompt */
    onManualCopy?: (payload: ManualCopySharePayload) => void;
}

export type SharePageResult =
    | "android"
    | "web-share"
    | "browser-share"
    | "wechat-guide"
    | "cancelled"
    | "clipboard"
    | "prompt"
    | "unavailable";

interface BrowserShareWindow extends Window {
    browser?: {
        app?: {
            share?: (data: { url: string; title?: string; description?: string }) => unknown;
        };
    };
    ucweb?: {
        startRequest?: (command: string, args: string[]) => unknown;
    };
    ucbrowser?: {
        web_share?: (
            title: string,
            description: string,
            url: string,
            targetApp: string,
            ...rest: string[]
        ) => unknown;
    };
}

function getErrorName(error: unknown): string | undefined {
    if (typeof error === "object" && error !== null && "name" in error && typeof error.name === "string") {
        return error.name;
    }
    return undefined;
}

/** AbortError 表示用户主动取消系统分享；InvalidStateError 表示上一次系统分享面板仍处于打开状态 */
function isShareCancelledOrActive(error: unknown): boolean {
    const name = getErrorName(error);
    return name === "AbortError" || name === "InvalidStateError";
}

export function isWeChatBrowser(userAgent?: string): boolean {
    const ua = userAgent ?? (typeof navigator !== "undefined" ? navigator.userAgent : "");
    return /\bMicroMessenger\b/i.test(ua);
}

/**
 * 同步选出当前浏览器可接受的 Web Share 载荷，避免在调用 navigator.share 前发生异步等待而丢失用户手势。
 */
function resolveWebSharePayload(title: string, url: string): ShareData | null {
    const candidates: ShareData[] = [
        { title, url },
        { url },
        { title, text: url },
    ];
    if (typeof navigator.canShare !== "function") {
        return candidates[0];
    }
    for (const candidate of candidates) {
        try {
            if (navigator.canShare(candidate)) return candidate;
        } catch {
            // 部分浏览器对特定字段校验抛错时继续尝试下一个载荷
        }
    }
    return null;
}

/**
 * 尝试调用部分手机浏览器内置的私有分享桥接（QQ 浏览器 / UC 浏览器 / 夸克等）。
 * 微信内置浏览器虽常带 MQQBrowser 标识，但禁止第三方页面调用外部分享桥接，需跳过。
 */
function tryBrowserNativeShare(title: string, url: string, userAgent: string): boolean {
    if (isWeChatBrowser(userAgent)) return false;

    const win = window as BrowserShareWindow;
    if (typeof win.browser?.app?.share === "function") {
        try {
            const result = win.browser.app.share({ url, title, description: title });
            if (result !== false) return true;
        } catch {
            // 桥接异常时继续尝试其他渠道或剪贴板回退
        }
    }

    if (typeof win.ucweb?.startRequest === "function") {
        try {
            const result = win.ucweb.startRequest("shell.page_share", [title, title, url, "", "", "", ""]);
            if (result !== false && result !== "false") return true;
        } catch {
            // 忽略并继续回退
        }
    }

    if (typeof win.ucbrowser?.web_share === "function") {
        try {
            const result = win.ucbrowser.web_share(title, title, url, "", "", "", "");
            if (result !== false && result !== "false") return true;
        } catch {
            // 忽略并继续回退
        }
    }

    return false;
}

/**
 * 分享当前页面或服务器地址，按能力优先顺序调度：
 * 1. 安卓 App 内优先调用原生系统分享面板（WrongNotebookAndroid.share）
 * 2. 支持 Web Share API 的浏览器（iOS Safari/Chrome/Edge、Android Chrome/Edge、桌面端 Edge/Safari/Chrome）调用 navigator.share
 * 3. 部分不支持 Web Share 的移动端浏览器（如 QQ 浏览器、UC/夸克）调用内置分享桥接
 * 4. 微信内置浏览器自动复制链接（兼容 HTTP 局域网）并引导使用右上角「···」系统转发菜单
 * 5. 其余不支持系统分享的环境自动复制到剪贴板并提示，仍失败时退回手动复制框
 */
export async function shareCurrentPage({
    fallbackTitle,
    copiedMessage,
    manualCopyPrompt,
    wechatGuideMessage,
    onWeChatGuide,
    onManualCopy,
}: SharePageOptions): Promise<SharePageResult> {
    if (typeof window === "undefined") return "unavailable";

    const bridge = getAndroidAppBridge();
    const url = window.location.href || bridge?.getServerUrl?.() || "";
    if (!url) return "unavailable";

    const title = (typeof document !== "undefined" ? document.title.trim() : "") || fallbackTitle;
    const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";

    if (bridge?.share) {
        try {
            bridge.share(title, "", url);
            return "android";
        } catch {
            // 早期桥接或调用异常时继续走 Web 分享 / 剪贴板复制回退
        }
    }

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        const payload = resolveWebSharePayload(title, url);
        if (payload) {
            try {
                await navigator.share(payload);
                return "web-share";
            } catch (error) {
                if (isShareCancelledOrActive(error)) return "cancelled";
            }
        }
    }

    if (tryBrowserNativeShare(title, url, userAgent)) {
        return "browser-share";
    }

    const inWeChat = isWeChatBrowser(userAgent);
    const copied = await copyText(url, (value) => {
        // 若由微信引导浮层或自定义复制弹窗接管，则不弹出原生 window.prompt（「好」/「取消」）
        if ((inWeChat && onWeChatGuide) || (!inWeChat && onManualCopy)) return;
        if (typeof window.prompt === "function") {
            window.prompt(manualCopyPrompt, value);
        }
    });

    if (inWeChat) {
        if (onWeChatGuide) {
            onWeChatGuide({ url, title, copied });
            return "wechat-guide";
        }
        if (copied) {
            toast.info(wechatGuideMessage || copiedMessage);
            return "wechat-guide";
        }
        return "prompt";
    }

    if (copied) {
        toast.success(copiedMessage);
        return "clipboard";
    }
    onManualCopy?.({ url, title });
    return "prompt";
}
