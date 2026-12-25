import "server-only";

import { InlineDataUrlStorage } from "./inline-storage";
import { LocalMediaStorage, loadLocalMediaConfigFromEnv } from "./local-storage";
import { S3MediaStorage, loadS3ConfigFromEnv } from "./s3-storage";

export {
    ALLOWED_MEDIA_EXTENSIONS,
    ALLOWED_MEDIA_MIME_TYPES,
    EXT_TO_MIME,
    MIME_TO_EXT,
    formatMediaRef,
    isDataUrl,
    isMediaRef,
    normalizeAllowedMimeType,
    parseDataUrl,
    parseMediaRef,
} from "./refs";
export type {
    AllowedMediaExtension,
    AllowedMediaMimeType,
    ParsedDataUrl,
    ParsedMediaRef,
} from "./refs";

export interface MediaPutResult {
    /** 外部存储返回 `media:<sha256>.<ext>`，内联模式返回 `data:` URL */
    ref: string;
    bytes: number;
    mimeType: string;
    deduplicated?: boolean;
}

export interface MediaStorage {
    readonly kind: "inline" | "s3" | "local";
    put(buffer: Buffer, mimeType: string): Promise<MediaPutResult>;
    get(ref: string): Promise<{ buffer: Buffer; mimeType: string } | null>;
    getSignedReadUrl(ref: string, ttlSeconds?: number): Promise<string | null>;
    exists(ref: string): Promise<boolean>;
    delete(ref: string): Promise<void>;
}

let cachedStorage: MediaStorage | null = null;
let cachedDriverKey: string | null = null;
let testOverrideStorage: MediaStorage | null = null;

/**
 * 解析当前配置的媒体存储驱动名称：
 * - 显式指定 MEDIA_STORAGE_DRIVER 时按配置生效；
 * - 未指定时，自托管生产环境（非 Vercel Serverless）默认使用 local 文件系统外部存储，
 *   测试、开发环境与 Vercel 默认使用 inline。
 */
export function resolveMediaStorageDriver(env: NodeJS.ProcessEnv = process.env): "inline" | "s3" | "local" {
    const raw = env.MEDIA_STORAGE_DRIVER?.trim().toLowerCase() ?? "";
    if (!raw) {
        return env.NODE_ENV === "production" && !env.VERCEL ? "local" : "inline";
    }
    if (raw === "inline" || raw === "s3" || raw === "local") {
        return raw;
    }
    throw new Error(`Unsupported MEDIA_STORAGE_DRIVER: "${raw}". Expected "inline", "local", or "s3".`);
}

/**
 * 获取全局媒体存储单例（按 MEDIA_STORAGE_DRIVER 惰性初始化）。
 */
export function getMediaStorage(): MediaStorage {
    if (testOverrideStorage) {
        return testOverrideStorage;
    }

    const driver = resolveMediaStorageDriver();
    const cacheKey = driver === "local" ? `local:${process.env.MEDIA_LOCAL_DIR ?? ""}` : driver;
    if (cachedStorage && cachedDriverKey === cacheKey) {
        return cachedStorage;
    }

    const storage: MediaStorage =
        driver === "s3"
            ? new S3MediaStorage(loadS3ConfigFromEnv())
            : driver === "local"
                ? new LocalMediaStorage(loadLocalMediaConfigFromEnv())
                : new InlineDataUrlStorage();

    cachedStorage = storage;
    cachedDriverKey = cacheKey;
    return storage;
}

/** 仅供测试注入自定义存储实例或重置单例 */
export function setMediaStorageForTest(storage: MediaStorage | null): void {
    testOverrideStorage = storage;
    cachedStorage = null;
    cachedDriverKey = null;
}

/** 仅供测试清空单例缓存 */
export function resetMediaStorageForTest(): void {
    testOverrideStorage = null;
    cachedStorage = null;
    cachedDriverKey = null;
}
