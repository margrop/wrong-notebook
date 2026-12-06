import "server-only";

import { createHash } from "node:crypto";
import {
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
    S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createLogger } from "@/lib/logger";
import { getErrorMessage } from "@/lib/error-message";
import {
    MIME_TO_EXT,
    formatMediaRef,
    normalizeAllowedMimeType,
    parseMediaRef,
} from "./refs";
import type { MediaPutResult, MediaStorage } from "./storage";

const logger = createLogger("media:s3");

const DEFAULT_SIGNED_URL_TTL_SECONDS = 3600;
const IMMUTABLE_CACHE_CONTROL = "private, max-age=31536000, immutable";

export interface S3MediaStorageConfig {
    bucket: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    /** 服务端上传/读取使用的 endpoint（国内云服务器可填同地域内网地址） */
    endpoint?: string;
    /** 浏览器可访问的 Presigned URL 公网/自定义域名 endpoint，默认回退 endpoint */
    publicEndpoint?: string;
    /** 对象键前缀（可选，首尾斜杠会自动归一化） */
    keyPrefix?: string;
    /** 是否强制使用 path-style（兼容 MinIO 等） */
    forcePathStyle?: boolean;
    /** 上传前是否通过 HeadObject 做 SHA-256 去重检查（默认 true） */
    deduplicateHeadCheck?: boolean;
}

export interface S3MediaStorageDeps {
    client?: S3Client;
    publicClient?: S3Client;
    signUrl?: (client: S3Client, command: GetObjectCommand, options: { expiresIn: number }) => Promise<string>;
}

/**
 * 从环境变量加载 S3 媒体存储配置；缺少必填项时抛出清晰错误（不暴露密钥值）。
 */
export function loadS3ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): S3MediaStorageConfig {
    const bucket = env.MEDIA_S3_BUCKET?.trim() ?? "";
    const region = env.MEDIA_S3_REGION?.trim() ?? "";
    const accessKeyId = env.MEDIA_S3_ACCESS_KEY_ID?.trim() ?? "";
    const secretAccessKey = env.MEDIA_S3_SECRET_ACCESS_KEY?.trim() ?? "";

    const missing: string[] = [];
    if (!bucket) missing.push("MEDIA_S3_BUCKET");
    if (!region) missing.push("MEDIA_S3_REGION");
    if (!accessKeyId) missing.push("MEDIA_S3_ACCESS_KEY_ID");
    if (!secretAccessKey) missing.push("MEDIA_S3_SECRET_ACCESS_KEY");

    if (missing.length > 0) {
        throw new Error(
            `S3 媒体存储配置不完整，缺少必填环境变量：${missing.join(", ")}`
        );
    }

    const endpoint = env.MEDIA_S3_ENDPOINT?.trim() || undefined;
    const publicEndpoint = env.MEDIA_S3_PUBLIC_ENDPOINT?.trim() || undefined;
    const keyPrefix = env.MEDIA_S3_KEY_PREFIX?.trim() || undefined;
    const forcePathStyle = env.MEDIA_S3_FORCE_PATH_STYLE?.trim().toLowerCase() === "true";
    const deduplicateHeadCheck = env.MEDIA_S3_DEDUP_HEAD_CHECK?.trim().toLowerCase() !== "false";

    return {
        bucket,
        region,
        accessKeyId,
        secretAccessKey,
        endpoint,
        publicEndpoint,
        keyPrefix,
        forcePathStyle,
        deduplicateHeadCheck,
    };
}

/** 归一化对象键前缀，去除首尾多余斜杠 */
export function normalizeKeyPrefix(prefix?: string): string {
    if (!prefix) return "";
    return prefix.replace(/^\/+|\/+$/g, "");
}

/** 根据 SHA-256 哈希、后缀与前缀生成两级打散的对象键 */
export function buildS3ObjectKey(hash: string, ext: string, keyPrefix?: string): string {
    const normalizedHash = hash.toLowerCase();
    const shard = normalizedHash.slice(0, 2);
    const filename = `${normalizedHash}.${ext}`;
    const prefix = normalizeKeyPrefix(keyPrefix);
    return prefix ? `${prefix}/${shard}/${filename}` : `${shard}/${filename}`;
}

function isS3NotFoundError(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    const err = error as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
    const status = err.$metadata?.httpStatusCode;
    return (
        status === 404 ||
        err.name === "NotFound" ||
        err.name === "NoSuchKey" ||
        err.Code === "NotFound" ||
        err.Code === "NoSuchKey"
    );
}

async function readBodyToBuffer(body: unknown): Promise<Buffer> {
    if (!body) {
        return Buffer.alloc(0);
    }
    if (Buffer.isBuffer(body)) {
        return body;
    }
    if (body instanceof Uint8Array) {
        return Buffer.from(body);
    }
    if (typeof (body as { transformToByteArray?: () => Promise<Uint8Array> }).transformToByteArray === "function") {
        const bytes = await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
        return Buffer.from(bytes);
    }
    // 兼容 Node Readable stream
    const chunks: Buffer[] = [];
    for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

function createS3Client(config: S3MediaStorageConfig, endpoint?: string): S3Client {
    return new S3Client({
        region: config.region,
        endpoint,
        forcePathStyle: config.forcePathStyle ?? false,
        credentials: {
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
        },
    });
}

/**
 * S3 兼容对象存储实现（支持阿里云 OSS、腾讯云 COS、Cloudflare R2、MinIO 等）：
 * - 按内容 SHA-256 哈希两级打散存储，支持 HeadObject 去重
 * - 支持服务端内网 endpoint 与浏览器签名公网 endpoint 分离
 * - 私有桶短期签名 URL 读取
 */
export class S3MediaStorage implements MediaStorage {
    readonly kind = "s3" as const;

    private readonly bucket: string;
    private readonly keyPrefix: string;
    private readonly deduplicateHeadCheck: boolean;
    private readonly client: S3Client;
    private readonly publicClient: S3Client;
    private readonly signUrl: (
        client: S3Client,
        command: GetObjectCommand,
        options: { expiresIn: number }
    ) => Promise<string>;

    constructor(config: S3MediaStorageConfig, deps: S3MediaStorageDeps = {}) {
        this.bucket = config.bucket;
        this.keyPrefix = normalizeKeyPrefix(config.keyPrefix);
        this.deduplicateHeadCheck = config.deduplicateHeadCheck ?? true;
        this.client = deps.client ?? createS3Client(config, config.endpoint);
        const signingEndpoint = config.publicEndpoint ?? config.endpoint;
        if (deps.publicClient) {
            this.publicClient = deps.publicClient;
        } else if (signingEndpoint === config.endpoint) {
            this.publicClient = this.client;
        } else {
            this.publicClient = createS3Client(config, signingEndpoint);
        }
        this.signUrl = deps.signUrl ?? ((c, cmd, opts) => getSignedUrl(c, cmd, opts));
    }

    private keyForRef(ref: string): { key: string; mimeType: string } | null {
        const parsed = parseMediaRef(ref);
        if (!parsed) return null;
        return {
            key: buildS3ObjectKey(parsed.hash, parsed.ext, this.keyPrefix),
            mimeType: parsed.mimeType,
        };
    }

    async put(buffer: Buffer, mimeType: string): Promise<MediaPutResult> {
        const normalizedMime = normalizeAllowedMimeType(mimeType);
        if (!normalizedMime) {
            throw new Error(`Unsupported media MIME type: ${mimeType}`);
        }

        const ext = MIME_TO_EXT[normalizedMime];
        const hash = createHash("sha256").update(buffer).digest("hex");
        const ref = formatMediaRef(hash, ext);
        const key = buildS3ObjectKey(hash, ext, this.keyPrefix);

        if (this.deduplicateHeadCheck) {
            try {
                await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
                logger.debug({ key, bytes: buffer.byteLength }, "S3 对象已存在，跳过重复上传");
                return {
                    ref,
                    bytes: buffer.byteLength,
                    mimeType: normalizedMime,
                    deduplicated: true,
                };
            } catch (error) {
                if (!isS3NotFoundError(error)) {
                    logger.warn(
                        { key, err: getErrorMessage(error) },
                        "S3 HeadObject 检查失败，继续执行上传"
                    );
                }
            }
        }

        await this.client.send(new PutObjectCommand({
            Bucket: this.bucket,
            Key: key,
            Body: buffer,
            ContentType: normalizedMime,
            CacheControl: IMMUTABLE_CACHE_CONTROL,
        }));

        logger.debug({ key, bytes: buffer.byteLength, mimeType: normalizedMime }, "S3 对象上传成功");
        return {
            ref,
            bytes: buffer.byteLength,
            mimeType: normalizedMime,
            deduplicated: false,
        };
    }

    async get(ref: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
        const target = this.keyForRef(ref);
        if (!target) return null;

        try {
            const response = await this.client.send(new GetObjectCommand({
                Bucket: this.bucket,
                Key: target.key,
            }));
            const buffer = await readBodyToBuffer(response.Body);
            const contentType = response.ContentType
                ? normalizeAllowedMimeType(response.ContentType) ?? target.mimeType
                : target.mimeType;
            return { buffer, mimeType: contentType };
        } catch (error) {
            if (isS3NotFoundError(error)) {
                return null;
            }
            throw error;
        }
    }

    async getSignedReadUrl(ref: string, ttlSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS): Promise<string | null> {
        const target = this.keyForRef(ref);
        if (!target) return null;

        const expiresIn = Number.isFinite(ttlSeconds) && ttlSeconds > 0
            ? Math.floor(ttlSeconds)
            : DEFAULT_SIGNED_URL_TTL_SECONDS;

        const command = new GetObjectCommand({
            Bucket: this.bucket,
            Key: target.key,
            ResponseCacheControl: IMMUTABLE_CACHE_CONTROL,
            ResponseContentType: target.mimeType,
        });

        return this.signUrl(this.publicClient, command, { expiresIn });
    }

    async exists(ref: string): Promise<boolean> {
        const target = this.keyForRef(ref);
        if (!target) return false;

        try {
            await this.client.send(new HeadObjectCommand({
                Bucket: this.bucket,
                Key: target.key,
            }));
            return true;
        } catch (error) {
            if (isS3NotFoundError(error)) {
                return false;
            }
            throw error;
        }
    }

    async delete(ref: string): Promise<void> {
        const target = this.keyForRef(ref);
        if (!target) return;

        try {
            await this.client.send(new DeleteObjectCommand({
                Bucket: this.bucket,
                Key: target.key,
            }));
            logger.debug({ key: target.key }, "S3 对象已删除");
        } catch (error) {
            if (!isS3NotFoundError(error)) {
                throw error;
            }
        }
    }
}
