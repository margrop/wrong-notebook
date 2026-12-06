import "server-only";

import {
    isDataUrl,
    normalizeAllowedMimeType,
    parseDataUrl,
} from "./refs";
import type { MediaPutResult, MediaStorage } from "./storage";

/**
 * 默认内联媒体存储实现：保持现有 `data:<mime>;base64,...` 零配置行为。
 */
export class InlineDataUrlStorage implements MediaStorage {
    readonly kind = "inline" as const;

    async put(buffer: Buffer, mimeType: string): Promise<MediaPutResult> {
        const normalizedMime = normalizeAllowedMimeType(mimeType);
        if (!normalizedMime) {
            throw new Error(`Unsupported media MIME type: ${mimeType}`);
        }
        const ref = `data:${normalizedMime};base64,${buffer.toString("base64")}`;
        return {
            ref,
            bytes: buffer.byteLength,
            mimeType: normalizedMime,
            deduplicated: false,
        };
    }

    async get(ref: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
        const parsed = parseDataUrl(ref);
        if (!parsed) return null;
        const normalizedMime = normalizeAllowedMimeType(parsed.mimeType);
        if (!normalizedMime) return null;
        return {
            buffer: Buffer.from(parsed.base64, "base64"),
            mimeType: normalizedMime,
        };
    }

    async getSignedReadUrl(): Promise<string | null> {
        return null;
    }

    async exists(ref: string): Promise<boolean> {
        if (!isDataUrl(ref)) return false;
        const parsed = parseDataUrl(ref);
        return parsed !== null && normalizeAllowedMimeType(parsed.mimeType) !== null;
    }

    async delete(): Promise<void> {
        // 内联存储随数据库字段生命周期销毁，无需额外删除操作
    }
}
