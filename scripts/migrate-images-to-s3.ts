/**
 * 历史图片离线迁移脚本：将 SQLite 中内联存储的 `data:image/...` 图片压缩后上传至 S3 兼容对象存储，
 * 并原子更新为 `media:<sha256>.<ext>` 引用。
 *
 * 用法：
 *   npx ts-node --compiler-options '{"module":"CommonJS"}' scripts/migrate-images-to-s3.ts --dry-run
 *   npx ts-node --compiler-options '{"module":"CommonJS"}' scripts/migrate-images-to-s3.ts --batch-size=50
 */
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { isDataUrl, normalizeAllowedMimeType, parseDataUrl } from "../src/lib/media/refs";
import type { MediaStorage } from "../src/lib/media/storage";

export interface MigrateImagesOptions {
    prisma: PrismaClient;
    storage?: MediaStorage;
    dryRun?: boolean;
    batchSize?: number;
    maxLongEdge?: number;
    webpQuality?: number;
    compress?: boolean;
    log?: (message: string) => void;
}

export interface MigrateImagesStats {
    dryRun: boolean;
    scannedRows: number;
    migratedRows: number;
    migratedFields: number;
    deduplicatedFields: number;
    skippedFields: number;
    originalDbChars: number;
    newDbChars: number;
    originalImageBytes: number;
    uploadedImageBytes: number;
    byTable: Record<string, { rows: number; fields: number }>;
}

interface ParsedCliArgs {
    dryRun: boolean;
    batchSize: number;
}

export function parseCliArgs(argv: string[]): ParsedCliArgs {
    let dryRun = false;
    let batchSize = 50;
    for (const arg of argv) {
        if (arg === "--dry-run") {
            dryRun = true;
        } else if (arg.startsWith("--batch-size=")) {
            const parsed = Number.parseInt(arg.slice("--batch-size=".length), 10);
            if (Number.isInteger(parsed) && parsed > 0) {
                batchSize = parsed;
            }
        }
    }
    return { dryRun, batchSize };
}

async function compressBufferIfSmaller(
    buffer: Buffer,
    mimeType: string,
    maxLongEdge: number,
    webpQuality: number,
    compress: boolean
): Promise<{ buffer: Buffer; mimeType: string }> {
    const normalized = normalizeAllowedMimeType(mimeType);
    if (!normalized) {
        throw new Error(`Unsupported MIME type: ${mimeType}`);
    }
    if (!compress) {
        return { buffer, mimeType: normalized };
    }
    try {
        const meta = await sharp(buffer, { failOn: "none" }).metadata();
        let pipeline = sharp(buffer, { failOn: "none" }).rotate();
        if (Math.max(meta.width ?? 0, meta.height ?? 0) > maxLongEdge) {
            pipeline = pipeline.resize({
                width: maxLongEdge,
                height: maxLongEdge,
                fit: "inside",
                withoutEnlargement: true,
            });
        }
        const webp = await pipeline.webp({ quality: webpQuality }).toBuffer();
        if (webp.byteLength > 0 && webp.byteLength < buffer.byteLength) {
            return { buffer: webp, mimeType: "image/webp" };
        }
    } catch {
        // 无法解码的旧图片安全回退原二进制上传
    }
    return { buffer, mimeType: normalized };
}

/**
 * 迁移 SQLite 中的全部内联 `data:` 图片到目标 `MediaStorage`（通常为 S3）。
 * 幂等：已为 `media:` 引用的记录不会被重复处理。
 */
export async function migrateImagesToS3(options: MigrateImagesOptions): Promise<MigrateImagesStats> {
    const {
        prisma,
        storage,
        dryRun = false,
        batchSize = 50,
        maxLongEdge = 1280,
        webpQuality = 65,
        compress = true,
        log = (msg: string) => console.log(msg),
    } = options;

    if (!dryRun && !storage) {
        throw new Error("正式迁移必须提供 S3 MediaStorage 实例");
    }

    const stats: MigrateImagesStats = {
        dryRun,
        scannedRows: 0,
        migratedRows: 0,
        migratedFields: 0,
        deduplicatedFields: 0,
        skippedFields: 0,
        originalDbChars: 0,
        newDbChars: 0,
        originalImageBytes: 0,
        uploadedImageBytes: 0,
        byTable: {
            ErrorItem: { rows: 0, fields: 0 },
            ExamQuestion: { rows: 0, fields: 0 },
            ExamAnswerSheet: { rows: 0, fields: 0 },
            ExamAnswerCrop: { rows: 0, fields: 0 },
            PracticeRecord: { rows: 0, fields: 0 },
        },
    };

    const convertField = async (raw: string | null | undefined): Promise<string | null> => {
        if (!raw || !isDataUrl(raw)) return null;
        const parsed = parseDataUrl(raw);
        if (!parsed || !normalizeAllowedMimeType(parsed.mimeType)) {
            stats.skippedFields += 1;
            return null;
        }
        const originalBuf = Buffer.from(parsed.base64, "base64");
        stats.originalDbChars += raw.length;
        stats.originalImageBytes += originalBuf.byteLength;

        if (dryRun) {
            stats.migratedFields += 1;
            return raw;
        }

        const prepared = await compressBufferIfSmaller(
            originalBuf,
            parsed.mimeType,
            maxLongEdge,
            webpQuality,
            compress
        );
        const putResult = await storage!.put(prepared.buffer, prepared.mimeType);
        stats.migratedFields += 1;
        stats.newDbChars += putResult.ref.length;
        if (putResult.deduplicated) {
            stats.deduplicatedFields += 1;
        } else {
            stats.uploadedImageBytes += putResult.bytes;
        }
        return putResult.ref;
    };

    const processTable = async <T extends { id: string }>(
        tableName: keyof MigrateImagesStats["byTable"],
        fetchBatch: (cursor: string | undefined) => Promise<T[]>,
        fieldsOf: (row: T) => Array<{ name: string; value: string | null | undefined }>,
        updateRow: (id: string, data: Record<string, string>) => Promise<void>
    ) => {
        let cursor: string | undefined;
        while (true) {
            const rows = await fetchBatch(cursor);
            if (rows.length === 0) break;
            cursor = rows[rows.length - 1].id;
            stats.scannedRows += rows.length;

            for (const row of rows) {
                const updates: Record<string, string> = {};
                let touchedFields = 0;
                for (const field of fieldsOf(row)) {
                    const converted = await convertField(field.value);
                    if (converted !== null) {
                        touchedFields += 1;
                        if (!dryRun) {
                            updates[field.name] = converted;
                        }
                    }
                }
                if (touchedFields > 0) {
                    if (!dryRun) {
                        await updateRow(row.id, updates);
                    }
                    stats.migratedRows += 1;
                    stats.byTable[tableName].rows += 1;
                    stats.byTable[tableName].fields += touchedFields;
                }
            }

            if (rows.length < batchSize) break;
        }
    };

    await processTable(
        "ErrorItem",
        (cursor) =>
            prisma.errorItem.findMany({
                where: {
                    OR: [
                        { originalImageUrl: { startsWith: "data:" } },
                        { figureImage: { startsWith: "data:" } },
                        { figureUploadImage: { startsWith: "data:" } },
                    ],
                },
                select: { id: true, originalImageUrl: true, figureImage: true, figureUploadImage: true },
                orderBy: { id: "asc" },
                take: batchSize,
                ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            }),
        (row) => [
            { name: "originalImageUrl", value: row.originalImageUrl },
            { name: "figureImage", value: row.figureImage },
            { name: "figureUploadImage", value: row.figureUploadImage },
        ],
        async (id, data) => {
            await prisma.errorItem.update({ where: { id }, data });
        }
    );

    await processTable(
        "ExamQuestion",
        (cursor) =>
            prisma.examQuestion.findMany({
                where: {
                    OR: [
                        { figureImage: { startsWith: "data:" } },
                        { figureUploadImage: { startsWith: "data:" } },
                    ],
                },
                select: { id: true, figureImage: true, figureUploadImage: true },
                orderBy: { id: "asc" },
                take: batchSize,
                ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            }),
        (row) => [
            { name: "figureImage", value: row.figureImage },
            { name: "figureUploadImage", value: row.figureUploadImage },
        ],
        async (id, data) => {
            await prisma.examQuestion.update({ where: { id }, data });
        }
    );

    await processTable(
        "ExamAnswerSheet",
        (cursor) =>
            prisma.examAnswerSheet.findMany({
                where: { image: { startsWith: "data:" } },
                select: { id: true, image: true },
                orderBy: { id: "asc" },
                take: batchSize,
                ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            }),
        (row) => [{ name: "image", value: row.image }],
        async (id, data) => {
            await prisma.examAnswerSheet.update({ where: { id }, data });
        }
    );

    await processTable(
        "ExamAnswerCrop",
        (cursor) =>
            prisma.examAnswerCrop.findMany({
                where: { image: { startsWith: "data:" } },
                select: { id: true, image: true },
                orderBy: { id: "asc" },
                take: batchSize,
                ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            }),
        (row) => [{ name: "image", value: row.image }],
        async (id, data) => {
            await prisma.examAnswerCrop.update({ where: { id }, data });
        }
    );

    await processTable(
        "PracticeRecord",
        (cursor) =>
            prisma.practiceRecord.findMany({
                where: { originalImageUrl: { startsWith: "data:" } },
                select: { id: true, originalImageUrl: true },
                orderBy: { id: "asc" },
                take: batchSize,
                ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
            }),
        (row) => [{ name: "originalImageUrl", value: row.originalImageUrl }],
        async (id, data) => {
            await prisma.practiceRecord.update({ where: { id }, data });
        }
    );

    const savedDbBytes = Math.max(0, stats.originalDbChars - stats.newDbChars);
    log(`[migrate-images-to-s3] 模式: ${dryRun ? "DRY-RUN（仅统计，不写库不上传）" : "正式迁移"}`);
    log(`[migrate-images-to-s3] 涉及记录: ${stats.migratedRows} 条，图片字段: ${stats.migratedFields} 个（去重命中: ${stats.deduplicatedFields}，跳过: ${stats.skippedFields}）`);
    log(`[migrate-images-to-s3] 原图二进制总计: ${(stats.originalImageBytes / 1024).toFixed(1)} KB`);
    if (!dryRun) {
        log(`[migrate-images-to-s3] 实际上传对象存储: ${(stats.uploadedImageBytes / 1024).toFixed(1)} KB，SQLite 预计释放文本体积: ${(savedDbBytes / 1024).toFixed(1)} KB`);
        log("[migrate-images-to-s3] 迁移完成！请在业务低峰期对 SQLite 执行 `VACUUM;` 以回收磁盘空间。");
    }

    return stats;
}

async function main() {
    const { dryRun, batchSize } = parseCliArgs(process.argv.slice(2));
    const prisma = new PrismaClient();
    try {
        let storage: MediaStorage | undefined;
        if (!dryRun) {
            const { S3MediaStorage, loadS3ConfigFromEnv } = await import("../src/lib/media/s3-storage");
            storage = new S3MediaStorage(loadS3ConfigFromEnv());
        }
        await migrateImagesToS3({ prisma, storage, dryRun, batchSize });
    } finally {
        await prisma.$disconnect();
    }
}

if (require.main === module) {
    void main().catch((error) => {
        console.error("[migrate-images-to-s3] 迁移失败:", error);
        process.exit(1);
    });
}
