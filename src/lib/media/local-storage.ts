import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
    EXT_TO_MIME,
    MIME_TO_EXT,
    formatMediaRef,
    normalizeAllowedMimeType,
    parseMediaRef,
} from "./refs";
import type { MediaPutResult, MediaStorage } from "./storage";

export interface LocalMediaStorageConfig {
    /** 本地媒体文件存储根目录 */
    baseDir: string;
}

/**
 * 从环境变量加载本地媒体存储配置。
 * 默认落盘到 `<cwd>/data/media`，可通过 `MEDIA_LOCAL_DIR` 覆盖。
 */
export function loadLocalMediaConfigFromEnv(
    env: NodeJS.ProcessEnv = process.env
): LocalMediaStorageConfig {
    const raw = env.MEDIA_LOCAL_DIR?.trim();
    const baseDir = raw ? path.resolve(raw) : path.resolve(process.cwd(), "data", "media");
    return { baseDir };
}

/**
 * 本地文件系统媒体存储驱动：
 * - 内容寻址去重（`<baseDir>/<hash[0:2]>/<hash[2:4]>/<sha256>.<ext>`），避免 SQLite 膨胀；
 * - 原子写入（临时文件 + rename），避免并发读到半截文件；
 * - 路径严格基于 `parseMediaRef` 校验后的 64 位 hex + 白名单扩展名，杜绝路径穿越。
 */
export class LocalMediaStorage implements MediaStorage {
    readonly kind = "local" as const;
    private readonly baseDir: string;

    constructor(config: LocalMediaStorageConfig) {
        this.baseDir = path.resolve(config.baseDir);
    }

    private resolveFilePath(sha256: string, ext: string): string {
        return path.join(this.baseDir, sha256.slice(0, 2), sha256.slice(2, 4), `${sha256}.${ext}`);
    }

    async put(buffer: Buffer, mimeType: string): Promise<MediaPutResult> {
        const normalizedMime = normalizeAllowedMimeType(mimeType);
        if (!normalizedMime) {
            throw new Error(`Unsupported media MIME type: ${mimeType}`);
        }
        const ext = MIME_TO_EXT[normalizedMime];
        const sha256 = createHash("sha256").update(buffer).digest("hex");
        const ref = formatMediaRef(sha256, ext);
        const filePath = this.resolveFilePath(sha256, ext);

        try {
            await fs.access(filePath);
            return { ref, bytes: buffer.byteLength, mimeType: normalizedMime, deduplicated: true };
        } catch {
            // 文件不存在，继续写入
        }

        await fs.mkdir(path.dirname(filePath), { recursive: true });
        const tmpPath = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
        try {
            await fs.writeFile(tmpPath, buffer);
            await fs.rename(tmpPath, filePath);
        } catch (error) {
            await fs.unlink(tmpPath).catch(() => undefined);
            throw error;
        }

        return { ref, bytes: buffer.byteLength, mimeType: normalizedMime, deduplicated: false };
    }

    async get(ref: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
        const parsed = parseMediaRef(ref);
        if (!parsed) return null;
        const filePath = this.resolveFilePath(parsed.hash, parsed.ext);
        try {
            const buffer = await fs.readFile(filePath);
            return { buffer, mimeType: EXT_TO_MIME[parsed.ext] };
        } catch (error) {
            if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
                return null;
            }
            throw error;
        }
    }

    async getSignedReadUrl(): Promise<string | null> {
        // 本地磁盘文件由 /api/media/resolve 鉴权后直接流式返回
        return null;
    }

    async exists(ref: string): Promise<boolean> {
        const parsed = parseMediaRef(ref);
        if (!parsed) return false;
        try {
            await fs.access(this.resolveFilePath(parsed.hash, parsed.ext));
            return true;
        } catch {
            return false;
        }
    }

    async delete(ref: string): Promise<void> {
        const parsed = parseMediaRef(ref);
        if (!parsed) return;
        const filePath = this.resolveFilePath(parsed.hash, parsed.ext);
        try {
            await fs.unlink(filePath);
        } catch (error) {
            if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") {
                throw error;
            }
        }
    }
}
