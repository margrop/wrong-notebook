// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shareCurrentPage } from "@/lib/share-page";
import { toast } from "@/lib/feedback";

vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const BASE_OPTIONS = {
    fallbackTitle: "智能错题本",
    copiedMessage: "链接已复制到剪贴板",
    manualCopyPrompt: "请复制以下链接分享：",
};

const originalNavigatorShare = Object.getOwnPropertyDescriptor(navigator, "share");
const originalNavigatorCanShare = Object.getOwnPropertyDescriptor(navigator, "canShare");
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const originalUserAgent = Object.getOwnPropertyDescriptor(navigator, "userAgent");
const originalExecCommand = Object.getOwnPropertyDescriptor(document, "execCommand");

function setNavigatorShare(value: unknown) {
    Object.defineProperty(navigator, "share", { value, configurable: true, writable: true });
}

function setNavigatorCanShare(value: unknown) {
    Object.defineProperty(navigator, "canShare", { value, configurable: true, writable: true });
}

function setUserAgent(value: string) {
    Object.defineProperty(navigator, "userAgent", { value, configurable: true, writable: true });
}

function setExecCommand(value: unknown) {
    Object.defineProperty(document, "execCommand", { value, configurable: true, writable: true });
}

function setClipboardWriteText(value: unknown) {
    Object.defineProperty(navigator, "clipboard", {
        value: value ? { writeText: value } : undefined,
        configurable: true,
        writable: true,
    });
}

describe("shareCurrentPage", () => {
    beforeEach(() => {
        document.title = "错题详情 - 智能错题本";
        vi.stubGlobal("prompt", vi.fn());
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
        delete (window as unknown as Record<string, unknown>).browser;
        delete (window as unknown as Record<string, unknown>).ucweb;
        delete (window as unknown as Record<string, unknown>).ucbrowser;
        if (originalNavigatorShare) Object.defineProperty(navigator, "share", originalNavigatorShare);
        else delete (navigator as unknown as Record<string, unknown>).share;
        if (originalNavigatorCanShare) Object.defineProperty(navigator, "canShare", originalNavigatorCanShare);
        else delete (navigator as unknown as Record<string, unknown>).canShare;
        if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
        else delete (navigator as unknown as Record<string, unknown>).clipboard;
        if (originalUserAgent) Object.defineProperty(navigator, "userAgent", originalUserAgent);
        else delete (navigator as unknown as Record<string, unknown>).userAgent;
        if (originalExecCommand) Object.defineProperty(document, "execCommand", originalExecCommand);
        else delete (document as unknown as Record<string, unknown>).execCommand;
    });

    it("安卓 App 内优先调用原生分享桥接", async () => {
        const androidShare = vi.fn();
        vi.stubGlobal("WrongNotebookAndroid", {
            changeServer: vi.fn(),
            getServerUrl: () => "https://notebook.example.test",
            getDeviceType: () => "phone",
            share: androidShare,
        });
        const webShare = vi.fn();
        setNavigatorShare(webShare);

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("android");
        expect(androidShare).toHaveBeenCalledWith("错题详情 - 智能错题本", "", window.location.href);
        expect(webShare).not.toHaveBeenCalled();
    });

    it("Web 端支持 navigator.share 时调用系统分享", async () => {
        const webShare = vi.fn().mockResolvedValue(undefined);
        setNavigatorShare(webShare);

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("web-share");
        expect(webShare).toHaveBeenCalledWith({
            title: "错题详情 - 智能错题本",
            url: window.location.href,
        });
        expect(toast.success).not.toHaveBeenCalled();
    });

    it("用户取消 Web 分享时不回退复制也不弹提示", async () => {
        const abort = Object.assign(new Error("Share canceled"), { name: "AbortError" });
        setNavigatorShare(vi.fn().mockRejectedValue(abort));
        const writeText = vi.fn();
        setClipboardWriteText(writeText);

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("cancelled");
        expect(writeText).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
    });

    it("不支持系统分享时复制链接到剪贴板并提示", async () => {
        setNavigatorShare(undefined);
        const writeText = vi.fn().mockResolvedValue(undefined);
        setClipboardWriteText(writeText);

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("clipboard");
        expect(writeText).toHaveBeenCalledWith(window.location.href);
        expect(toast.success).toHaveBeenCalledWith(BASE_OPTIONS.copiedMessage);
    });

    it("剪贴板写入失败时退回手动复制框", async () => {
        setNavigatorShare(vi.fn().mockRejectedValue(new Error("NotAllowedError")));
        setClipboardWriteText(vi.fn().mockRejectedValue(new Error("NotSecureContext")));

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("prompt");
        expect(window.prompt).toHaveBeenCalledWith(BASE_OPTIONS.manualCopyPrompt, window.location.href);
        expect(toast.success).not.toHaveBeenCalled();
    });

    it("canShare 不接受标题时自动切换为仅 URL 载荷调用系统分享", async () => {
        const webShare = vi.fn().mockResolvedValue(undefined);
        const canShare = vi.fn((data: ShareData) => !("title" in data && data.title));
        setNavigatorShare(webShare);
        setNavigatorCanShare(canShare);

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("web-share");
        expect(webShare).toHaveBeenCalledWith({ url: window.location.href });
    });

    it("canShare 全部拒绝时跳过 navigator.share 并回退复制", async () => {
        const webShare = vi.fn();
        setNavigatorShare(webShare);
        setNavigatorCanShare(vi.fn().mockReturnValue(false));
        setClipboardWriteText(vi.fn().mockResolvedValue(undefined));

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("clipboard");
        expect(webShare).not.toHaveBeenCalled();
        expect(toast.success).toHaveBeenCalledWith(BASE_OPTIONS.copiedMessage);
    });

    it("已有系统分享面板打开（InvalidStateError）时不回退复制", async () => {
        const invalidState = Object.assign(new Error("Share already active"), { name: "InvalidStateError" });
        setNavigatorShare(vi.fn().mockRejectedValue(invalidState));
        const writeText = vi.fn();
        setClipboardWriteText(writeText);

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("cancelled");
        expect(writeText).not.toHaveBeenCalled();
    });

    it("QQ 浏览器在缺少 Web Share 时调用内置 browser.app.share", async () => {
        setNavigatorShare(undefined);
        setUserAgent("Mozilla/5.0 (Linux; Android 14) MQQBrowser/15.0");
        const qqShare = vi.fn();
        (window as unknown as { browser?: unknown }).browser = { app: { share: qqShare } };

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("browser-share");
        expect(qqShare).toHaveBeenCalledWith({
            url: window.location.href,
            title: "错题详情 - 智能错题本",
            description: "错题详情 - 智能错题本",
        });
    });

    it("UC/夸克浏览器在缺少 Web Share 时调用内置 ucweb.startRequest", async () => {
        setNavigatorShare(undefined);
        setUserAgent("Mozilla/5.0 (Linux; Android 14) UCBrowser/16.0");
        const startRequest = vi.fn();
        (window as unknown as { ucweb?: unknown }).ucweb = { startRequest };

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("browser-share");
        expect(startRequest).toHaveBeenCalledWith("shell.page_share", [
            "错题详情 - 智能错题本",
            "错题详情 - 智能错题本",
            window.location.href,
            "",
            "",
            "",
            "",
        ]);
    });

    it("UC iOS 浏览器在缺少 Web Share 时调用 ucbrowser.web_share", async () => {
        setNavigatorShare(undefined);
        setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) UCBrowser/16.0");
        const webShare = vi.fn();
        (window as unknown as { ucbrowser?: unknown }).ucbrowser = { web_share: webShare };

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("browser-share");
        expect(webShare).toHaveBeenCalledWith(
            "错题详情 - 智能错题本",
            "错题详情 - 智能错题本",
            window.location.href,
            "",
            "",
            "",
            "",
        );
    });

    it("微信浏览器优先尝试 Web Share，不支持时跳过 QQ 桥接并触发微信分享引导", async () => {
        setNavigatorShare(undefined);
        setUserAgent("Mozilla/5.0 (Linux; Android 14) MicroMessenger/8.0.50 MQQBrowser/13.0");
        const qqShare = vi.fn();
        (window as unknown as { browser?: unknown }).browser = { app: { share: qqShare } };
        setClipboardWriteText(vi.fn().mockResolvedValue(undefined));
        const onWeChatGuide = vi.fn();

        const result = await shareCurrentPage({
            ...BASE_OPTIONS,
            wechatGuideMessage: "请点击右上角分享",
            onWeChatGuide,
        });

        expect(result).toBe("wechat-guide");
        expect(qqShare).not.toHaveBeenCalled();
        expect(onWeChatGuide).toHaveBeenCalledWith({
            url: window.location.href,
            title: "错题详情 - 智能错题本",
            copied: true,
        });
        expect(toast.success).not.toHaveBeenCalled();
    });

    it("微信浏览器复制失败且已传引导回调时交由浮层处理而不弹原生 prompt", async () => {
        setNavigatorShare(undefined);
        setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) MicroMessenger/8.0.50");
        setClipboardWriteText(undefined);
        setExecCommand(vi.fn().mockReturnValue(false));
        const onWeChatGuide = vi.fn();

        const result = await shareCurrentPage({ ...BASE_OPTIONS, onWeChatGuide });

        expect(result).toBe("wechat-guide");
        expect(window.prompt).not.toHaveBeenCalled();
        expect(onWeChatGuide).toHaveBeenCalledWith({
            url: window.location.href,
            title: "错题详情 - 智能错题本",
            copied: false,
        });
    });

    it("局域网 HTTP 缺少 navigator.clipboard 时回退到 execCommand 自动复制", async () => {
        setNavigatorShare(undefined);
        setClipboardWriteText(undefined);
        const execCommand = vi.fn().mockReturnValue(true);
        setExecCommand(execCommand);

        const result = await shareCurrentPage(BASE_OPTIONS);

        expect(result).toBe("clipboard");
        expect(execCommand).toHaveBeenCalledWith("copy");
        expect(window.prompt).not.toHaveBeenCalled();
        expect(toast.success).toHaveBeenCalledWith(BASE_OPTIONS.copiedMessage);
    });

    it("传入 onManualCopy 时，自动复制失败不弹原生 prompt 而交由内置全选复制弹窗处理", async () => {
        setNavigatorShare(undefined);
        setClipboardWriteText(undefined);
        setExecCommand(vi.fn().mockReturnValue(false));
        const onManualCopy = vi.fn();

        const result = await shareCurrentPage({ ...BASE_OPTIONS, onManualCopy });

        expect(result).toBe("prompt");
        expect(window.prompt).not.toHaveBeenCalled();
        expect(onManualCopy).toHaveBeenCalledWith({
            url: window.location.href,
            title: "错题详情 - 智能错题本",
        });
    });
});
