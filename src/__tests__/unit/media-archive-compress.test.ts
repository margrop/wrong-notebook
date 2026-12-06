// @vitest-environment node
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaStorage } from "@/lib/media/storage";

vi.mock("@/lib/logger", () => ({
    createLogger: () => ({
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    }),
}));

import {
    compressImageForArchive,
    shouldArchiveCompress,
} from "@/lib/media/archive-compress";
import {
    persistImageValue,
    resolveImageToDataUrl,
    toClientMediaUrl,
} from "@/lib/media/persist";
import {
    isMediaRef,
    resetMediaStorageForTest,
    setMediaStorageForTest,
} from "@/lib/media/storage";

/** 使用 sharp 生成一张带噪点/渐变的大尺寸 PNG，确保压缩为 WebP 后体积明显更小 */
async function createTestPng(width: number, height: number): Promise<Buffer> {
    const raw = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = (y * width + x) * 3;
            raw[idx] = (x * 7 + y * 3) & 255;
            raw[idx + 1] = (x * 5 + y * 11) & 255;
            raw[idx + 2] = (x * 13 + y * 2) & 255;
        }
    }
    return sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

describe("archive-compress", () => {
    it("shouldArchiveCompress 在 s3 默认开启、inline 默认关闭，并支持环境变量覆写", () => {
        expect(shouldArchiveCompress("s3", {})).toBe(true);
        expect(shouldArchiveCompress("inline", {})).toBe(false);
        expect(shouldArchiveCompress("inline", { MEDIA_ARCHIVE_COMPRESS: "true" })).toBe(true);
        expect(shouldArchiveCompress("s3", { MEDIA_ARCHIVE_COMPRESS: "false" })).toBe(false);
    });

    it("大图按最长边 1280px 缩放并转为更小的 WebP", async () => {
        const png = await createTestPng(1600, 800);
        const result = await compressImageForArchive(png, "image/png", {
            maxLongEdge: 1280,
            webpQuality: 65,
        });

        expect(result.compressed).toBe(true);
        expect(result.mimeType).toBe("image/webp");
        expect(result.finalBytes).toBeLessThan(result.originalBytes);

        const meta = await sharp(result.buffer).metadata();
        expect(meta.width).toBe(1280);
        expect(meta.height).toBe(640);
    });

    it("小图不放大原图尺寸", async () => {
        const png = await createTestPng(300, 200);
        const result = await compressImageForArchive(png, "image/png", {
            maxLongEdge: 1280,
            webpQuality: 65,
        });

        const meta = await sharp(result.buffer).metadata();
        expect(meta.width).toBe(300);
        expect(meta.height).toBe(200);
    });

    it("无法解码的图片字节安全回退原二进制", async () => {
        const broken = Buffer.from("not-a-real-image");
        const result = await compressImageForArchive(broken, "image/jpeg");
        expect(result.compressed).toBe(false);
        expect(result.mimeType).toBe("image/jpeg");
        expect(result.buffer.equals(broken)).toBe(true);
    });
});

describe("persistImageValue / resolveImageToDataUrl / toClientMediaUrl", () => {
    beforeEach(() => {
        resetMediaStorageForTest();
        delete process.env.MEDIA_STORAGE_DRIVER;
        delete process.env.MEDIA_ARCHIVE_COMPRESS;
    });

    afterEach(() => {
        resetMediaStorageForTest();
    });

    it("inline 默认模式下原样返回 data URL，不改动内容", async () => {
        const png = await createTestPng(120, 80);
        const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
        const persisted = await persistImageValue(dataUrl);
        expect(persisted).toBe(dataUrl);
    });

    it("s3 模式下压缩上传返回 media: 引用，且 resolveImageToDataUrl 可还原、toClientMediaUrl 转为鉴权路径", async () => {
        const store = new Map<string, { buffer: Buffer; mimeType: string }>();
        const fakeS3: MediaStorage = {
            kind: "s3",
            async put(buffer, mimeType) {
                const ext = mimeType === "image/webp" ? "webp" : "png";
                const ref = `media:${"a".repeat(64)}.${ext}`;
                const deduplicated = store.has(ref);
                store.set(ref, { buffer, mimeType });
                return { ref, bytes: buffer.byteLength, mimeType, deduplicated };
            },
            async get(ref) {
                return store.get(ref) ?? null;
            },
            async getSignedReadUrl(ref) {
                return store.has(ref) ? `https://cdn.example.com/${ref}` : null;
            },
            async exists(ref) {
                return store.has(ref);
            },
            async delete(ref) {
                store.delete(ref);
            },
        };
        setMediaStorageForTest(fakeS3);

        const png = await createTestPng(400, 300);
        const dataUrl = `data:image/png;base64,${png.toString("base64")}`;

        const ref = await persistImageValue(dataUrl);
        expect(isMediaRef(ref)).toBe(true);
        // 再次持久化已有 media: 引用应原样返回
        expect(await persistImageValue(ref)).toBe(ref);

        const restored = await resolveImageToDataUrl(ref);
        expect(restored?.startsWith("data:image/")).toBe(true);

        expect(toClientMediaUrl(ref)).toBe(`/api/media/resolve?ref=${encodeURIComponent(ref)}`);
        expect(toClientMediaUrl(dataUrl)).toBe(dataUrl);
    });
});
