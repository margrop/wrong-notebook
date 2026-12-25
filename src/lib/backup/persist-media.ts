import "server-only";

import type { NormalizedImportData } from "./import-parser";
import { shouldArchiveCompress } from "@/lib/media/archive-compress";
import { persistImageValue, persistOptionalImageValue } from "@/lib/media/persist";
import { getMediaStorage, isMediaRef } from "@/lib/media/storage";

/**
 * 事务外预处理备份文件中的全部内联图片：
 * - `MEDIA_STORAGE_DRIVER=inline` 且未开启存档压缩时直接跳过，零开销；
 * - `MEDIA_STORAGE_DRIVER=s3` / `local`（或显式开启存档压缩）时将 `data:` 图片压缩并落库为 `media:` 引用。
 *
 * 返回本次新落盘的外部 `media:` 引用列表，供后续事务失败回滚时异步清理孤儿对象。
 */
export async function persistBackupMedia(normalized: NormalizedImportData): Promise<string[]> {
    const storage = getMediaStorage();
    if (storage.kind === "inline" && !shouldArchiveCompress(storage.kind)) {
        return [];
    }

    const persistedRefs = new Set<string>();
    const persistRequired = async (value: string): Promise<string> => {
        const wasRef = isMediaRef(value);
        const result = await persistImageValue(value);
        if (!wasRef && isMediaRef(result)) persistedRefs.add(result);
        return result;
    };
    const persistOptional = async (value: string | null | undefined): Promise<string | null> => {
        const wasRef = typeof value === "string" && isMediaRef(value);
        const result = await persistOptionalImageValue(value);
        if (!wasRef && result && isMediaRef(result)) persistedRefs.add(result);
        return result;
    };

    for (const item of normalized.errorItems) {
        if (item.raw.originalImageUrl) {
            item.raw.originalImageUrl = await persistRequired(item.raw.originalImageUrl);
        }
        if (item.figureImage) {
            item.figureImage = await persistOptional(item.figureImage);
        }
        if (item.figureUploadImage) {
            item.figureUploadImage = await persistOptional(item.figureUploadImage);
        }
    }

    for (const record of normalized.practiceRecords) {
        if (record.raw.originalImageUrl) {
            record.raw.originalImageUrl = await persistRequired(record.raw.originalImageUrl);
        }
    }

    for (const paper of normalized.examPapers) {
        for (const question of paper.raw.questions ?? []) {
            if (question.figureImage) {
                question.figureImage = await persistOptional(question.figureImage);
            }
            if (question.figureUploadImage) {
                question.figureUploadImage = await persistOptional(question.figureUploadImage);
            }
        }
        for (const sheet of paper.answerSheets) {
            if (sheet.raw.image) {
                sheet.raw.image = await persistRequired(sheet.raw.image);
            }
            for (const crop of sheet.crops) {
                if (crop.raw.image) {
                    crop.raw.image = await persistRequired(crop.raw.image);
                }
            }
        }
    }

    return [...persistedRefs];
}
