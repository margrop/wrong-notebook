import "server-only";

import fs from "fs";
import path from "path";
import { collectAllExternalMediaRefs } from "./lifecycle";
import { formatMediaRef, ALLOWED_MEDIA_EXTENSIONS } from "./refs";
import type { AllowedMediaExtension } from "./refs";
import { loadLocalMediaConfigFromEnv } from "./local-storage";
import { createLogger } from "@/lib/logger";

const logger = createLogger("media:gc");
const DEFAULT_MIN_AGE_MS = 60 * 60 * 1000; // 1 hour grace window for in-flight uploads
const HASH_FILE_RE = /^([a-f0-9]{64})\.([a-z0-9]+)$/i;

export interface OrphanGcOptions {
    /** 本地媒体存储根目录，默认读取 MEDIA_LOCAL_DIR */
    dir?: string;
    /** 仅清理修改时间早于该阈值的孤儿文件，避免误删进行中的上传（默认 1 小时） */
    minAgeMs?: number;
    /** 试运行：只统计不删除 */
    dryRun?: boolean;
    /** 可选覆盖当前引用集合（便于单元测试） */
    referencedRefs?: Iterable<string>;
}

export interface OrphanGcResult {
    scanned: number;
    orphans: number;
    deleted: number;
    reclaimedBytes: number;
}

/**
 * 扫描本地内容寻址媒体目录，清理不再被任何数据库记录引用的孤儿文件。
 */
export async function sweepOrphanLocalMediaFiles(options: OrphanGcOptions = {}): Promise<OrphanGcResult> {
    const rootDir = options.dir ?? loadLocalMediaConfigFromEnv().baseDir;
    const minAgeMs = options.minAgeMs ?? DEFAULT_MIN_AGE_MS;
    const dryRun = options.dryRun === true;
    const result: OrphanGcResult = { scanned: 0, orphans: 0, deleted: 0, reclaimedBytes: 0 };

    if (!fs.existsSync(rootDir)) {
        return result;
    }

    const activeRefs = new Set<string>(
        options.referencedRefs ? Array.from(options.referencedRefs) : await collectAllExternalMediaRefs(),
    );
    const cutoff = Date.now() - minAgeMs;

    const walk = (currentDir: string) => {
        const entries = fs.readdirSync(currentDir, { withFileTypes: true });
        for (const entry of entries) {
            const fullPath = path.join(currentDir, entry.name);
            if (entry.isDirectory()) {
                walk(fullPath);
                continue;
            }
            if (!entry.isFile()) continue;

            const match = HASH_FILE_RE.exec(entry.name);
            if (!match) continue;
            const ext = match[2].toLowerCase() as AllowedMediaExtension;
            if (!ALLOWED_MEDIA_EXTENSIONS.includes(ext)) continue;

            result.scanned += 1;
            const ref = formatMediaRef(match[1].toLowerCase(), ext);
            if (activeRefs.has(ref)) continue;

            const stat = fs.statSync(fullPath);
            if (stat.mtimeMs > cutoff) continue;

            result.orphans += 1;
            result.reclaimedBytes += stat.size;
            if (!dryRun) {
                try {
                    fs.unlinkSync(fullPath);
                    result.deleted += 1;
                } catch (error) {
                    logger.warn({ error, fullPath }, "Failed to delete orphan local media file");
                }
            }
        }
    };

    walk(rootDir);
    logger.info({ rootDir, dryRun, ...result }, "Local media orphan GC finished");
    return result;
}
