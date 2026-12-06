import "server-only";

import type { NormalizedImportData } from "./import-parser";
import { shouldArchiveCompress } from "@/lib/media/archive-compress";
import { persistImageValue, persistOptionalImageValue } from "@/lib/media/persist";
import { getMediaStorage } from "@/lib/media/storage";

/**
 * 事务外预处理备份文件中的全部内联图片：
 * - `MEDIA_STORAGE_DRIVER=inline` 且未开启存档压缩时直接跳过，零开销；
 * - `MEDIA_STORAGE_DRIVER=s3`（或显式开启存档压缩）时将 `data:` 图片压缩并落库为 `media:` 引用。
 */
export async function persistBackupMedia(normalized: NormalizedImportData): Promise<void> {
    const storage = getMediaStorage();
    if (storage.kind === "inline" && !shouldArchiveCompress(storage.kind)) {
        return;
    }

    for (const item of normalized.errorItems) {
        if (item.raw.originalImageUrl) {
            item.raw.originalImageUrl = await persistImageValue(item.raw.originalImageUrl);
        }
        if (item.figureImage) {
            item.figureImage = await persistOptionalImageValue(item.figureImage);
        }
        if (item.figureUploadImage) {
            item.figureUploadImage = await persistOptionalImageValue(item.figureUploadImage);
        }
    }

    for (const record of normalized.practiceRecords) {
        if (record.raw.originalImageUrl) {
            record.raw.originalImageUrl = await persistImageValue(record.raw.originalImageUrl);
        }
    }

    for (const paper of normalized.examPapers) {
        for (const question of paper.raw.questions ?? []) {
            if (question.figureImage) {
                question.figureImage = await persistOptionalImageValue(question.figureImage);
            }
            if (question.figureUploadImage) {
                question.figureUploadImage = await persistOptionalImageValue(question.figureUploadImage);
            }
        }
        for (const sheet of paper.answerSheets) {
            if (sheet.raw.image) {
                sheet.raw.image = await persistImageValue(sheet.raw.image);
            }
            for (const crop of sheet.crops) {
                if (crop.raw.image) {
                    crop.raw.image = await persistImageValue(crop.raw.image);
                }
            }
        }
    }
}
