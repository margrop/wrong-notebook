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
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

function setNavigatorShare(value: unknown) {
    Object.defineProperty(navigator, "share", { value, configurable: true, writable: true });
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
        if (originalNavigatorShare) Object.defineProperty(navigator, "share", originalNavigatorShare);
        else delete (navigator as unknown as Record<string, unknown>).share;
        if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
        else delete (navigator as unknown as Record<string, unknown>).clipboard;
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
});
