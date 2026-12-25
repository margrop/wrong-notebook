import { NextResponse } from "next/server";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { internalError, badRequest, forbidden, taskAlreadyRunning } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { findRunningTask, reserveBackgroundTask } from "@/lib/background-tasks";
import type { BackgroundTaskHandle } from "@/lib/background-tasks";
import { importSpeeches } from "@/lib/tts/speech-cache";
import { parseBackupFile } from "@/lib/backup/format";
import { migrateBackupToCanonical } from "@/lib/backup/migrations";
import { isZipBuffer, unpackBackupZipArchive } from "@/lib/backup/zip-archive";
import { MAX_BACKUP_IMPORT_BYTES } from "@/lib/backup/limits";
import { normalizeBackupForImport } from "@/lib/backup/import-parser";
import { persistBackupMedia } from "@/lib/backup/persist-media";
import {
    importBackupData,
    scheduleImportMasteryEvaluation,
} from "@/lib/backup/import-writer";
import {
    BATCH_IMPORT_THRESHOLD,
    importBackupDataInBatches,
} from "@/lib/backup/import-writer/batched";
import type { ImportStats } from "@/lib/backup/import-writer";
import { cleanupOrphanMediaRefs } from "@/lib/media/lifecycle";
import { readRequestBodyBuffer, RequestBodyTooLargeError } from "@/lib/request-body";
import { rowsBucket } from "@/lib/telemetry/schema";
import { recordEvent } from "@/lib/telemetry/server";

const logger = createLogger('api:import');
const gunzipAsync = promisify(gunzip);

export const POST = withUser(async (req: Request, { user, session }: AuthenticatedContext) => {
    const { searchParams } = new URL(req.url);
    const importAll = searchParams.get('all') === 'true';
    // 合并其他账号的备份：非本人邮箱时也允许导入，数据全部归到当前账号，偏好设置不还原
    const merge = searchParams.get('merge') === 'true';
    // 异步后台模式：大备份可传 ?async=true 立即返回 202 并通过后台任务轮询进度
    const runAsync = searchParams.get('async') === 'true';

    // 只有管理员可以导入全部数据
    if (importAll && session.user.role !== 'admin') {
        return forbidden("Admin role required");
    }

    try {
        let raw: Buffer;
        try {
            raw = await readRequestBodyBuffer(req, MAX_BACKUP_IMPORT_BYTES);
        } catch (error) {
            if (error instanceof RequestBodyTooLargeError) {
                return badRequest(`Request body too large (max ${MAX_BACKUP_IMPORT_BYTES / (1024 * 1024)}MB)`);
            }
            throw error;
        }

        let rawBody: unknown;
        if (isZipBuffer(raw)) {
            try {
                rawBody = unpackBackupZipArchive(raw, MAX_BACKUP_IMPORT_BYTES);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') {
                    return badRequest(`Import file too large after decompression (max ${MAX_BACKUP_IMPORT_BYTES / (1024 * 1024)}MB)`);
                }
                logger.warn({ error, userId: user.id }, 'Invalid zip backup');
                return badRequest("Invalid zip backup file");
            }
        } else {
            const gzipped = raw.length > 1 && raw[0] === 0x1f && raw[1] === 0x8b;
            let decompressed: Buffer;
            if (gzipped) {
                try {
                    // 异步解压避免阻塞事件循环，同时限制最大输出体积防压缩炸弹
                    decompressed = await gunzipAsync(raw, { maxOutputLength: MAX_BACKUP_IMPORT_BYTES });
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') {
                        return badRequest(`Import file too large after decompression (max ${MAX_BACKUP_IMPORT_BYTES / (1024 * 1024)}MB)`);
                    }
                    logger.warn({ error, userId: user.id }, 'Invalid gzip backup');
                    return badRequest("Invalid gzip backup file");
                }
            } else {
                decompressed = raw;
            }
            if (decompressed.length > MAX_BACKUP_IMPORT_BYTES) {
                return badRequest(`Import file too large after decompression (max ${MAX_BACKUP_IMPORT_BYTES / (1024 * 1024)}MB)`);
            }

            try {
                rawBody = JSON.parse(decompressed.toString('utf8'));
            } catch {
                return badRequest("Invalid JSON in backup file");
            }
        }
        const parsed = parseBackupFile(migrateBackupToCanonical(rawBody));
        if (!parsed.success) {
            return badRequest("Invalid import data format");
        }
        const body = parsed.data;

        // 非管理员模式：导出数据属于当前用户，或显式要求合并其他账号的备份
        if (!importAll && body.user.email !== user.email && !merge) {
            return badRequest("Import data does not belong to current user");
        }

        const ownAdminProfile = user.role === 'admin' && user.id === session.user.id;
        const normalized = normalizeBackupForImport(body, body.user.email === user.email, ownAdminProfile);
        const useBatched = runAsync || normalized.errorItems.length > BATCH_IMPORT_THRESHOLD;

        // 按目标防重复：同一用户同一时刻只允许一个数据导入任务（reserve 失败返回 409，不写库）
        const target = `user:${user.id}:data-import`;
        const handle = reserveBackgroundTask({
            userId: user.id,
            kind: 'data_import',
            target,
            total: Math.max(1, normalized.errorItems.length + 2),
        });
        if (!handle) {
            return taskAlreadyRunning(findRunningTask(user.id, target) ?? { id: '', kind: 'data_import', startedAt: '', target });
        }

        const executeImport = async (taskHandle: BackgroundTaskHandle): Promise<ImportStats> => {
            let persistedMediaRefs: string[] = [];
            try {
                // 事务外完成备份图片持久化（local/s3 模式下写入对象存储并去重，inline 模式下零开销跳过）
                persistedMediaRefs = (await persistBackupMedia(normalized)) ?? [];
                const { stats, masteryIds } = useBatched
                    ? await importBackupDataInBatches({
                        user,
                        importAll,
                        normalized,
                        onProgress: (done, total) => taskHandle.setProgress(done, total),
                    })
                    : await runSerializedTransaction(
                        (tx) => importBackupData({ tx, user, importAll, normalized }),
                        { timeout: 120000 },
                    );

                scheduleImportMasteryEvaluation(masteryIds);
                // 语音缓存不在数据库中，数据导入成功后再写入；失败只记录日志，不影响已导入的数据
                stats.ttsSpeechesImported = await importSpeeches(body.ttsSpeeches).catch((error: unknown) => {
                    logger.warn({ error }, 'Failed to import TTS speeches');
                    return 0;
                });
                taskHandle.succeed({ stats });

                logger.info({
                    userId: user.id,
                    scope: importAll ? 'all' : merge && body.user.email !== user.email ? 'merge' : 'user',
                    batched: useBatched,
                    ...stats,
                }, 'Data import completed');

                void recordEvent("data_imported", { rows: rowsBucket(stats.errorItemsCreated) });
                return stats;
            } catch (error) {
                taskHandle.fail(error);
                if (persistedMediaRefs.length > 0) {
                    void cleanupOrphanMediaRefs(persistedMediaRefs).catch((cleanupError: unknown) => {
                        logger.warn({ error: cleanupError, count: persistedMediaRefs.length }, 'Failed to clean up orphan media after import rollback');
                    });
                }
                throw error;
            }
        };

        if (runAsync) {
            void executeImport(handle).catch((error: unknown) => {
                logger.error({ error, userId: user.id, taskId: handle.id }, 'Async data import failed');
            });
            return NextResponse.json({
                accepted: true,
                taskId: handle.id,
                target,
            }, { status: 202 });
        }

        const stats = await executeImport(handle);
        return NextResponse.json({
            success: true,
            taskId: handle.id,
            stats,
        });
    } catch (error) {
        logger.error({ error, userId: user.id }, 'Import failed');
        return internalError("Failed to import data", { error, scope: "api:import" });
    }
});
