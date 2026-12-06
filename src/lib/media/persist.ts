import "server-only";

import { compressImageForArchive, shouldArchiveCompress } from "./archive-compress";
import {
    isDataUrl,
    isMediaRef,
    normalizeAllowedMimeType,
    parseDataUrl,
} from "./refs";
import { getMediaStorage } from "./storage";

export interface PersistImageOptions {
    /** 显式覆盖是否执行存档二次压缩；未指定时由 shouldArchiveCompress 决定 */
    archiveCompress?: boolean;
}

/**
 * 统一图片持久化入口：
 * - 已是合法 `media:<sha256>.<ext>`：原样返回；
 * - 为 `data:image/...`：
 *   - 当前驱动为 `s3`：按需存档压缩 → `storage.put()` → 返回 `media:<sha256>.<ext>`；
 *   - 当前驱动为 `inline`：默认原样返回；若显式开启存档压缩，则压缩后返回新 `data:` URL；
 * - 空串或其他外部 URL：原样返回。
 */
export async function persistImageValue(
    dataUrlOrRef: string,
    options: PersistImageOptions = {}
): Promise<string> {
    if (!dataUrlOrRef) return dataUrlOrRef;
    const trimmed = dataUrlOrRef.trim();
    if (!trimmed) return "";
    if (isMediaRef(trimmed)) return trimmed;
    if (!isDataUrl(trimmed)) return dataUrlOrRef;

    const parsed = parseDataUrl(trimmed);
    if (!parsed) return dataUrlOrRef;
    const normalizedMime = normalizeAllowedMimeType(parsed.mimeType);
    if (!normalizedMime) return dataUrlOrRef;

    const storage = getMediaStorage();
    const doCompress = options.archiveCompress ?? shouldArchiveCompress(storage.kind);

    if (storage.kind === "inline" && !doCompress) {
        return dataUrlOrRef;
    }

    let buffer: Buffer = Buffer.from(parsed.base64, "base64");
    let mimeType = normalizedMime;

    if (doCompress) {
        const compressed = await compressImageForArchive(buffer, mimeType);
        buffer = compressed.buffer;
        mimeType = compressed.mimeType;
    }

    const result = await storage.put(buffer, mimeType);
    return result.ref;
}

/** 可选图片字段持久化（null/undefined/空串保持原值） */
export async function persistOptionalImageValue(
    value: string | null | undefined,
    options: PersistImageOptions = {}
): Promise<string | null> {
    if (value == null) return null;
    if (!value.trim()) return null;
    return persistImageValue(value, options);
}

/**
 * 将数据库中的图片字段值解析为标准 `data:<mime>;base64,...` URL（供 AI 调用、Word 导出、全量备份导出使用）：
 * - 已是 `data:` URL：原样返回；
 * - 为 `media:<key>`：从当前 `MediaStorage` 拉取二进制并转为 `data:` URL，缺失时返回 `null`；
 * - 空值返回 `null`，其他 URL 原样返回。
 */
export async function resolveImageToDataUrl(value: string | null | undefined): Promise<string | null> {
    if (!value) return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (isDataUrl(trimmed)) return trimmed;
    if (!isMediaRef(trimmed)) return trimmed;

    const loaded = await getMediaStorage().get(trimmed);
    if (!loaded) return null;
    return `data:${loaded.mimeType};base64,${loaded.buffer.toString("base64")}`;
}

/**
 * 将数据库中的 `media:<key>` 引用转换为前端可安全赋给 `<img src>` 的鉴权分发 URL；
 * 非 `media:` 值（历史 `data:` URL、空值、HTTP URL）原样返回。
 */
export function toClientMediaUrl(value: string | null | undefined): string | null {
    if (value == null) return null;
    if (!isMediaRef(value)) return value;
    return `/api/media/resolve?ref=${encodeURIComponent(value)}`;
}
