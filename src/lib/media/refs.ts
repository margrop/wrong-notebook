/**
 * 媒体引用纯函数工具（前后端通用，不依赖 Node.js 运行时）。
 *
 * 引用格式约定：
 * - 内联模式：`data:image/<ext>;base64,...`
 * - 外部存储模式：`media:<sha256>.<ext>`（例如 `media:a1b2...webp`）
 */

export const ALLOWED_MEDIA_MIME_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
] as const;

export type AllowedMediaMimeType = (typeof ALLOWED_MEDIA_MIME_TYPES)[number];

export const ALLOWED_MEDIA_EXTENSIONS = ["jpg", "png", "webp", "gif"] as const;
export type AllowedMediaExtension = (typeof ALLOWED_MEDIA_EXTENSIONS)[number];

export const MIME_TO_EXT: Record<AllowedMediaMimeType, AllowedMediaExtension> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
};

export const EXT_TO_MIME: Record<AllowedMediaExtension, AllowedMediaMimeType> = {
    jpg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
};

const MEDIA_REF_PATTERN = /^media:([a-f0-9]{64})\.(jpg|png|webp|gif)$/;
const DATA_URL_PATTERN = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;

export type MediaRef = `media:${string}.${AllowedMediaExtension}`;
export type DataUrl = `data:${string};base64,${string}`;

export interface ParsedMediaRef {
    ref: string;
    hash: string;
    ext: AllowedMediaExtension;
    mimeType: AllowedMediaMimeType;
}

export interface ParsedDataUrl {
    mimeType: string;
    base64: string;
}

/**
 * 归一化并校验允许存储的图片 MIME 类型（支持将 image/jpg 归为 image/jpeg）。
 * 不在白名单内（含 image/svg+xml）时返回 null。
 */
export function normalizeAllowedMimeType(mimeType: string): AllowedMediaMimeType | null {
    const normalized = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (normalized === "image/jpg") {
        return "image/jpeg";
    }
    if ((ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes(normalized)) {
        return normalized as AllowedMediaMimeType;
    }
    return null;
}

/** 判断字符串是否为合法的外部媒体引用（`media:<sha256>.<ext>`） */
export function isMediaRef(value: unknown): value is MediaRef {
    return typeof value === "string" && MEDIA_REF_PATTERN.test(value);
}

/** 解析外部媒体引用；格式非法时返回 null（防止路径穿越与非法后缀） */
export function parseMediaRef(value: string): ParsedMediaRef | null {
    const match = MEDIA_REF_PATTERN.exec(value);
    if (!match) return null;
    const hash = match[1];
    const ext = match[2] as AllowedMediaExtension;
    return {
        ref: value,
        hash,
        ext,
        mimeType: EXT_TO_MIME[ext],
    };
}

/** 构造标准外部媒体引用字符串 */
export function formatMediaRef(hash: string, ext: AllowedMediaExtension): string {
    return `media:${hash.toLowerCase()}.${ext}`;
}

/** 判断字符串是否为 base64 图片 Data URI */
export function isDataUrl(value: unknown): value is DataUrl {
    return typeof value === "string" && DATA_URL_PATTERN.test(value);
}

/** 解析 base64 图片 Data URI；格式非法时返回 null */
export function parseDataUrl(value: string): ParsedDataUrl | null {
    const match = DATA_URL_PATTERN.exec(value);
    if (!match) return null;
    return {
        mimeType: match[1].toLowerCase(),
        base64: match[2].replace(/\s+/g, ""),
    };
}
