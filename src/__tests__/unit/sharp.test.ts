// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logger", () => ({
    createLogger: vi.fn(() => ({
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    })),
}));

import { isSharpDisabledInRuntime, loadSharp, resetSharpLoaderForTest } from "@/lib/sharp";
import { prepareFigureImage, renderFigureComparison } from "@/lib/ai/figure-image";
import { compressImageForArchive } from "@/lib/media/archive-compress";

describe("sharp runtime guard", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        resetSharpLoaderForTest();
    });

    it("在 Linux + Electron 运行时默认禁用 sharp，避免原生 ABI 冲突崩溃", () => {
        expect(isSharpDisabledInRuntime({
            platform: "linux",
            versions: { electron: "45.0.0" },
            env: {},
        })).toBe(true);
    });

    it("显式设置 WN_ALLOW_LINUX_ELECTRON_SHARP=true 时放行 sharp", () => {
        expect(isSharpDisabledInRuntime({
            platform: "linux",
            versions: { electron: "45.0.0" },
            env: { WN_ALLOW_LINUX_ELECTRON_SHARP: "true" },
        })).toBe(false);
    });

    it("在标准 Linux Node、macOS Electron、Windows Electron 环境下允许加载 sharp", () => {
        expect(isSharpDisabledInRuntime({
            platform: "linux",
            versions: { node: "22.0.0" },
            env: {},
        })).toBe(false);
        expect(isSharpDisabledInRuntime({
            platform: "darwin",
            versions: { electron: "45.0.0" },
            env: {},
        })).toBe(false);
        expect(isSharpDisabledInRuntime({
            platform: "win32",
            versions: { electron: "45.0.0" },
            env: {},
        })).toBe(false);
    });

    it("Linux Electron 环境下 loadSharp 直接返回 null 而不触发原生加载", async () => {
        const result = await loadSharp({
            platform: "linux",
            versions: { electron: "45.0.0" },
            env: {},
        });
        expect(result).toBeNull();
    });

    it("在 Linux Electron 环境下配图准备、对比图渲染与存档压缩均安全降级不崩溃", async () => {
        const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");
        const originalVersions = Object.getOwnPropertyDescriptor(process, "versions");

        Object.defineProperty(process, "platform", {
            value: "linux",
            configurable: true,
        });
        Object.defineProperty(process, "versions", {
            value: { ...process.versions, electron: "45.0.0" },
            configurable: true,
        });

        try {
            resetSharpLoaderForTest();

            const prepared = await prepareFigureImage("QUJD", "image/jpeg", { x1: 100, y1: 100, x2: 500, y2: 500 });
            expect(prepared).toEqual({
                base64: "QUJD",
                mimeType: "image/jpeg",
                width: null,
                height: null,
                cropped: false,
            });

            const comparison = await renderFigureComparison(
                { base64: "QUJD", mimeType: "image/png", width: 800, height: 400, cropped: false },
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>',
            );
            expect(comparison).toBeNull();

            const raw = Buffer.from("fake-png-bytes");
            const compressed = await compressImageForArchive(raw, "image/png");
            expect(compressed).toEqual({
                buffer: raw,
                mimeType: "image/png",
                compressed: false,
                originalBytes: raw.byteLength,
                finalBytes: raw.byteLength,
            });
        } finally {
            if (originalPlatform) Object.defineProperty(process, "platform", originalPlatform);
            if (originalVersions) Object.defineProperty(process, "versions", originalVersions);
            resetSharpLoaderForTest();
        }
    });
});
