// @vitest-environment jsdom
import { act, createElement, useEffect, type ChangeEvent } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const feedbackMocks = vi.hoisted(() => ({
    toast: { warning: vi.fn(), error: vi.fn(), info: vi.fn(), success: vi.fn() },
}));
vi.mock("@/lib/feedback", () => feedbackMocks);
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import {
    clipboardImageToFile,
    extractImageFromPasteEvent,
    isClipboardReadSupported,
    isScreenshotSupported,
    MAX_MULTI_UPLOAD_IMAGES,
    useUploadZone,
} from "@/lib/hooks/use-upload-files";
import { LanguageProvider, loadEnTranslations } from "@/contexts/LanguageContext";

describe("use-upload-files 纯函数", () => {
    describe("clipboardImageToFile", () => {
        it("无名字的 Blob 按类型生成文件名", () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date("2026-11-04T12:00:00Z"));
            const blob = new Blob(["x"], { type: "image/png" });
            const file = clipboardImageToFile(blob);
            expect(file).toBeInstanceOf(File);
            expect(file.name).toMatch(/^clipboard-\d+\.png$/);
            expect(file.type).toBe("image/png");
            vi.useRealTimers();
        });

        it("Blob 缺少 type 时回退为 image/png", () => {
            const blob = new Blob(["x"]);
            const file = clipboardImageToFile(blob);
            expect(file.type).toBe("image/png");
            expect(file.name).toMatch(/\.png$/);
        });

        it("带名字的 File 原样返回", () => {
            const original = new File(["x"], "pasted.png", { type: "image/png" });
            expect(clipboardImageToFile(original)).toBe(original);
        });

        it("File 名字为空字符串时生成新名字", () => {
            const emptyName = new File(["x"], "", { type: "image/jpeg" });
            const file = clipboardImageToFile(emptyName);
            expect(file.name).toMatch(/^clipboard-\d+\.jpeg$/);
        });
    });

    describe("extractImageFromPasteEvent", () => {
        const makeEvent = (items: Partial<DataTransferItem>[], target: EventTarget | null = null): ClipboardEvent =>
            ({ clipboardData: { items }, target }) as unknown as ClipboardEvent;

        it("提取第一个图片 item", () => {
            const png = new File(["x"], "a.png", { type: "image/png" });
            const event = makeEvent([
                { kind: "string", type: "text/plain" },
                { kind: "file", type: "image/png", getAsFile: () => png },
            ]);
            expect(extractImageFromPasteEvent(event)).toBe(png);
        });

        it("没有图片时返回 null", () => {
            const event = makeEvent([{ kind: "string", type: "text/plain" }]);
            expect(extractImageFromPasteEvent(event)).toBeNull();
        });

        it("clipboardData 缺失时返回 null", () => {
            const event = { clipboardData: null } as unknown as ClipboardEvent;
            expect(extractImageFromPasteEvent(event)).toBeNull();
        });

        it("目标是 INPUT 时不拦截（返回 null）", () => {
            const png = new File(["x"], "a.png", { type: "image/png" });
            const target = document.createElement("input");
            const event = makeEvent(
                [{ kind: "file", type: "image/png", getAsFile: () => png }],
                target,
            );
            expect(extractImageFromPasteEvent(event)).toBeNull();
        });

        it("目标是 contentEditable 元素时不拦截（返回 null）", () => {
            const png = new File(["x"], "a.png", { type: "image/png" });
            const target = document.createElement("div");
            Object.defineProperty(target, "isContentEditable", { value: true });
            const event = makeEvent(
                [{ kind: "file", type: "image/png", getAsFile: () => png }],
                target,
            );
            expect(extractImageFromPasteEvent(event)).toBeNull();
        });
    });

    describe("isClipboardReadSupported", () => {
        const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

        beforeEach(() => {
            Object.defineProperty(navigator, "clipboard", {
                value: { read: vi.fn() },
                configurable: true,
            });
        });

        afterEach(() => {
            if (originalClipboard) {
                Object.defineProperty(navigator, "clipboard", originalClipboard);
            } else {
                // @ts-expect-error 恢复为未定义
                delete navigator.clipboard;
            }
        });

        it("客户端且支持 clipboard.read 时返回 true", () => {
            expect(isClipboardReadSupported(true)).toBe(true);
        });

        it("非客户端（SSR）时返回 false", () => {
            expect(isClipboardReadSupported(false)).toBe(false);
        });

        it("缺少 clipboard API 时返回 false", () => {
            // @ts-expect-error 模拟不支持的环境
            delete navigator.clipboard;
            expect(isClipboardReadSupported(true)).toBe(false);
        });

        it("clipboard.read 不是函数时返回 false", () => {
            Object.defineProperty(navigator, "clipboard", { value: {}, configurable: true });
            expect(isClipboardReadSupported(true)).toBe(false);
        });
    });

    describe("isScreenshotSupported", () => {
        it("非客户端（SSR）时返回 false", () => {
            expect(isScreenshotSupported(false)).toBe(false);
        });

        it("客户端但缺少 getDisplayMedia 时返回 false", () => {
            const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
            Object.defineProperty(navigator, "mediaDevices", { value: {}, configurable: true });
            expect(isScreenshotSupported(true)).toBe(false);
            if (originalMediaDevices) {
                Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
            } else {
                // @ts-expect-error 恢复为未定义
                delete navigator.mediaDevices;
            }
        });
    });
});

describe("useUploadZone 屏幕截图轨道释放", () => {
    type ScreenshotFn = () => Promise<void>;
    let container: HTMLDivElement;
    let root: Root | null = null;
    let originalMediaDevices: PropertyDescriptor | undefined;
    let createElementSpy: ReturnType<typeof vi.spyOn> | null = null;

    function Harness({ onReady }: { onReady: (fn: ScreenshotFn) => void }) {
        const { handleScreenshot } = useUploadZone({ onImageSelect: vi.fn(), isAnalyzing: false });
        useEffect(() => { onReady(handleScreenshot); }, [handleScreenshot, onReady]);
        return null;
    }

    beforeEach(async () => {
        feedbackMocks.toast.error.mockReset();
        localStorage.setItem("app-language", "en");
        await loadEnTranslations();
        originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
        container = document.createElement("div");
        document.body.appendChild(container);
    });

    afterEach(async () => {
        if (root) {
            await act(async () => root!.unmount());
            root = null;
        }
        container.remove();
        createElementSpy?.mockRestore();
        createElementSpy = null;
        localStorage.clear();
        if (originalMediaDevices) {
            Object.defineProperty(navigator, "mediaDevices", originalMediaDevices);
        } else {
            // @ts-expect-error 恢复为未定义
            delete navigator.mediaDevices;
        }
    });

    async function renderHarness(): Promise<ScreenshotFn> {
        const onReady = vi.fn<(fn: ScreenshotFn) => void>();
        await act(async () => {
            root = createRoot(container);
            root.render(createElement(LanguageProvider, null, createElement(Harness, { onReady })));
        });
        const fn = onReady.mock.calls.at(-1)?.[0];
        expect(fn).toBeTypeOf("function");
        return fn!;
    }

    it("获取视频轨道失败时仍在 finally 停止屏幕共享", async () => {
        const stop = vi.fn();
        const stream = {
            getVideoTracks: () => [],
            getTracks: () => [{ stop }],
        };
        Object.defineProperty(navigator, "mediaDevices", {
            value: { getDisplayMedia: vi.fn().mockResolvedValue(stream) },
            configurable: true,
        });

        const screenshot = await renderHarness();
        await act(async () => { await screenshot(); });
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it("视频尺寸为 0 时停止轨道并使用英文界面文案", async () => {
        const stop = vi.fn();
        const track = { stop, getSettings: () => ({}) };
        const stream = {
            getVideoTracks: () => [track],
            getTracks: () => [track],
        };
        Object.defineProperty(navigator, "mediaDevices", {
            value: { getDisplayMedia: vi.fn().mockResolvedValue(stream) },
            configurable: true,
        });

        const originalCreate = document.createElement.bind(document);
        createElementSpy = vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
            if (tag !== "video") return originalCreate(tag);
            const video = originalCreate("video");
            Object.defineProperty(video, "play", { value: () => Promise.resolve() });
            Object.defineProperty(video, "onloadedmetadata", {
                set(fn: () => void) { queueMicrotask(fn); },
                configurable: true,
            });
            Object.defineProperty(video, "videoWidth", { value: 0 });
            Object.defineProperty(video, "videoHeight", { value: 0 });
            return video;
        }) as typeof document.createElement);

        const screenshot = await renderHarness();
        await act(async () => { await screenshot(); });

        expect(stop).toHaveBeenCalledTimes(1);
        expect(feedbackMocks.toast.error).toHaveBeenLastCalledWith(
            "Screenshot failed: The captured video has no valid dimensions",
        );
    });
});

describe("useUploadZone 多图选择与截断提示 (#300)", () => {
    let container: HTMLDivElement;
    let root: Root | null = null;

    function makeFiles(count: number): File[] {
        return Array.from({ length: count }, (_, idx) => new File(["x"], `photo-${idx + 1}.png`, { type: "image/png" }));
    }

    beforeEach(() => {
        feedbackMocks.toast.warning.mockReset();
        localStorage.clear();
        container = document.createElement("div");
        document.body.appendChild(container);
    });

    afterEach(async () => {
        if (root) {
            await act(async () => root!.unmount());
            root = null;
        }
        container.remove();
        localStorage.clear();
    });

    it("有多图回调时选择 6 张全部透传，不再静默截断为 4 张", async () => {
        const onImageSelect = vi.fn();
        const onImagesSelect = vi.fn();
        let capturedHandlePicked: ((event: ChangeEvent<HTMLInputElement>) => void) | null = null;

        function Harness() {
            const { handlePicked } = useUploadZone({ onImageSelect, onImagesSelect, isAnalyzing: false });
            capturedHandlePicked = handlePicked;
            return null;
        }

        await act(async () => {
            root = createRoot(container);
            root.render(createElement(LanguageProvider, null, createElement(Harness)));
        });

        const files = makeFiles(6);
        await act(async () => {
            capturedHandlePicked!({ target: { files, value: "fake" } } as unknown as ChangeEvent<HTMLInputElement>);
        });

        expect(onImagesSelect).toHaveBeenCalledTimes(1);
        expect(onImagesSelect).toHaveBeenCalledWith(files);
        expect(feedbackMocks.toast.warning).not.toHaveBeenCalled();
    });

    it("超出多图上限时明确提示截断数量，不静默丢弃", async () => {
        const onImagesSelect = vi.fn();
        let capturedHandlePicked: ((event: ChangeEvent<HTMLInputElement>) => void) | null = null;

        function Harness() {
            const { handlePicked } = useUploadZone({ onImageSelect: vi.fn(), onImagesSelect, isAnalyzing: false });
            capturedHandlePicked = handlePicked;
            return null;
        }

        await act(async () => {
            root = createRoot(container);
            root.render(createElement(LanguageProvider, null, createElement(Harness)));
        });

        const files = makeFiles(MAX_MULTI_UPLOAD_IMAGES + 3);
        await act(async () => {
            capturedHandlePicked!({ target: { files, value: "fake" } } as unknown as ChangeEvent<HTMLInputElement>);
        });

        expect(onImagesSelect).toHaveBeenCalledTimes(1);
        expect(onImagesSelect.mock.calls[0][0]).toHaveLength(MAX_MULTI_UPLOAD_IMAGES);
        expect(feedbackMocks.toast.warning).toHaveBeenCalledTimes(1);
    });

    it("未传多图回调时选中多张会明确提示仅处理第 1 张", async () => {
        const onImageSelect = vi.fn();
        let capturedHandlePicked: ((event: ChangeEvent<HTMLInputElement>) => void) | null = null;

        function Harness() {
            const { handlePicked } = useUploadZone({ onImageSelect, isAnalyzing: false });
            capturedHandlePicked = handlePicked;
            return null;
        }

        await act(async () => {
            root = createRoot(container);
            root.render(createElement(LanguageProvider, null, createElement(Harness)));
        });

        const files = makeFiles(3);
        await act(async () => {
            capturedHandlePicked!({ target: { files, value: "fake" } } as unknown as ChangeEvent<HTMLInputElement>);
        });

        expect(onImageSelect).toHaveBeenCalledTimes(1);
        expect(onImageSelect).toHaveBeenCalledWith(files[0]);
        expect(feedbackMocks.toast.warning).toHaveBeenCalledTimes(1);
    });
});
