import "server-only";

import { createLogger } from "@/lib/logger";
import { getErrorMessage } from "@/lib/error-message";
import { loadSharp } from "@/lib/sharp";
import { normalizeAllowedMimeType } from "./refs";
import type { AllowedMediaMimeType } from "./refs";

const logger = createLogger("media:archive-compress");

/** 存档二次压缩默认最长边限制（像素） */
export const DEFAULT_ARCHIVE_MAX_LONG_EDGE = 1280;
/** 存档二次压缩默认 WebP 质量（1-100） */
export const DEFAULT_ARCHIVE_WEBP_QUALITY = 65;

export interface ArchiveCompressOptions {
    maxLongEdge?: number;
    webpQuality?: number;
}

export interface ArchiveCompressResult {
    buffer: Buffer;
    mimeType: AllowedMediaMimeType;
    compressed: boolean;
    originalBytes: number;
    finalBytes: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number, min: number, max: number): number {
    if (!raw) return fallback;
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return fallback;
    const value = Number.parseInt(trimmed, 10);
    if (!Number.isSafeInteger(value) || value < min || value > max) return fallback;
    return value;
}

/**
 * 判断当前是否应对入库存档图片执行二次降质压缩：
 * - `MEDIA_ARCHIVE_COMPRESS=false` 显式关闭；
 * - `MEDIA_ARCHIVE_COMPRESS=true` 显式开启（inline 模式也可启用）；
 * - 未显式设置时：仅外部存储（s3）默认开启，inline 默认关闭以保持零回归。
 */
export function shouldArchiveCompress(
    storageKind: "inline" | "s3" | "local",
    env: Record<string, string | undefined> = process.env
): boolean {
    const flag = env.MEDIA_ARCHIVE_COMPRESS?.trim().toLowerCase();
    if (flag === "false") return false;
    if (flag === "true") return true;
    return storageKind !== "inline";
}

/**
 * 对入库存档的位图执行二次降质压缩（不影响发给 AI 的原图清晰度）：
 * - 自动按 EXIF 旋转校正；
 * - 最长边限制默认 1280px（MEDIA_ARCHIVE_MAX_LONG_EDGE），不放大原图；
 * - 优先转为 WebP，质量默认 65（MEDIA_ARCHIVE_WEBP_QUALITY）；
 * - 仅在压缩后体积更小时采用压缩结果，否则保留原二进制；
 * - sharp 不可用或解码失败时安全回退原二进制，不阻断入库。
 */
export async function compressImageForArchive(
    buffer: Buffer,
    mimeType: string,
    options: ArchiveCompressOptions = {},
    env: Record<string, string | undefined> = process.env
): Promise<ArchiveCompressResult> {
    const normalizedMime = normalizeAllowedMimeType(mimeType);
    if (!normalizedMime) {
        throw new Error(`Unsupported media MIME type: ${mimeType}`);
    }

    const originalBytes = buffer.byteLength;
    const sharp = await loadSharp();
    if (!sharp) {
        return {
            buffer,
            mimeType: normalizedMime,
            compressed: false,
            originalBytes,
            finalBytes: originalBytes,
        };
    }

    const maxLongEdge = options.maxLongEdge
        ?? parsePositiveInt(env.MEDIA_ARCHIVE_MAX_LONG_EDGE, DEFAULT_ARCHIVE_MAX_LONG_EDGE, 64, 8192);
    const webpQuality = options.webpQuality
        ?? parsePositiveInt(env.MEDIA_ARCHIVE_WEBP_QUALITY, DEFAULT_ARCHIVE_WEBP_QUALITY, 1, 100);

    try {
        const instance = sharp(buffer, { failOn: "none" });
        const metadata = await instance.metadata();
        const width = metadata.width ?? 0;
        const height = metadata.height ?? 0;

        let pipeline = sharp(buffer, { failOn: "none" }).rotate();
        if (Math.max(width, height) > maxLongEdge) {
            pipeline = pipeline.resize({
                width: maxLongEdge,
                height: maxLongEdge,
                fit: "inside",
                withoutEnlargement: true,
            });
        }

        const compressed = await pipeline.webp({ quality: webpQuality }).toBuffer();
        if (compressed.byteLength > 0 && compressed.byteLength < originalBytes) {
            return {
                buffer: compressed,
                mimeType: "image/webp",
                compressed: true,
                originalBytes,
                finalBytes: compressed.byteLength,
            };
        }

        return {
            buffer,
            mimeType: normalizedMime,
            compressed: false,
            originalBytes,
            finalBytes: originalBytes,
        };
    } catch (error) {
        logger.warn(
            { err: getErrorMessage(error), mimeType: normalizedMime, originalBytes },
            "存档图片压缩失败，已回退保留原图"
        );
        return {
            buffer,
            mimeType: normalizedMime,
            compressed: false,
            originalBytes,
            finalBytes: originalBytes,
        };
    }
}
