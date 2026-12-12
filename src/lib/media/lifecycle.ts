import "server-only";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { accessibleErrorItemWhere, getNotebookAccessSets } from "@/lib/notebook-access";
import { getMediaStorage, isMediaRef } from "./storage";

const logger = createLogger("media:lifecycle");

export type MediaEntityType =
    | "error_item"
    | "exam_question"
    | "exam_answer_sheet"
    | "exam_answer_crop"
    | "practice_record";

export interface MediaRefRegistration {
    mediaRef: string;
    userId: string;
    subjectId?: string | null;
    entity: MediaEntityType;
    entityId: string;
}

/** 登记外部媒体引用到索引表（幂等） */
export async function registerMediaRef(entry: MediaRefRegistration): Promise<void> {
    if (!isMediaRef(entry.mediaRef)) return;
    try {
        await prisma.mediaRefIndex.upsert({
            where: {
                mediaRef_entity_entityId: {
                    mediaRef: entry.mediaRef,
                    entity: entry.entity,
                    entityId: entry.entityId,
                },
            },
            create: {
                mediaRef: entry.mediaRef,
                userId: entry.userId,
                subjectId: entry.subjectId ?? null,
                entity: entry.entity,
                entityId: entry.entityId,
            },
            update: {
                userId: entry.userId,
                subjectId: entry.subjectId ?? null,
            },
        });
    } catch (error) {
        logger.warn({ error, mediaRef: entry.mediaRef }, "Failed to register media ref index");
    }
}

/** 检查指定 `media:<key>` 在 5 张业务表中是否仍有任意引用（防止误删内容寻址去重后的共享对象） */
export async function isMediaRefStillReferenced(ref: string): Promise<boolean> {
    if (!isMediaRef(ref)) return false;

    const errorItem = await prisma.errorItem.findFirst({
        where: { OR: [{ originalImageUrl: ref }, { figureImage: ref }, { figureUploadImage: ref }] },
        select: { id: true },
    });
    if (errorItem) return true;

    const examQuestion = await prisma.examQuestion.findFirst({
        where: { OR: [{ figureImage: ref }, { figureUploadImage: ref }] },
        select: { id: true },
    });
    if (examQuestion) return true;

    const answerSheet = await prisma.examAnswerSheet.findFirst({
        where: { image: ref },
        select: { id: true },
    });
    if (answerSheet) return true;

    const answerCrop = await prisma.examAnswerCrop.findFirst({
        where: { image: ref },
        select: { id: true },
    });
    if (answerCrop) return true;

    const practiceRecord = await prisma.practiceRecord.findFirst({
        where: { originalImageUrl: ref },
        select: { id: true },
    });
    return Boolean(practiceRecord);
}

/**
 * 清理孤儿外部媒体对象：
 * 对每个候选 `media:<key>` 复核是否已无任何数据库引用；若确实成为孤儿，则删除索引并调用 `MediaStorage.delete()`。
 */
export async function cleanupOrphanMediaRefs(
    candidateRefs: Iterable<string | null | undefined>,
): Promise<string[]> {
    const uniqueRefs = new Set<string>();
    for (const ref of candidateRefs) {
        if (ref && isMediaRef(ref)) uniqueRefs.add(ref);
    }
    if (uniqueRefs.size === 0) return [];

    const storage = getMediaStorage();
    const deleted: string[] = [];

    for (const ref of uniqueRefs) {
        try {
            const stillReferenced = await isMediaRefStillReferenced(ref);
            if (stillReferenced) continue;

            await prisma.mediaRefIndex.deleteMany({ where: { mediaRef: ref } }).catch(() => undefined);
            if (storage.kind !== "inline") {
                await storage.delete(ref);
            }
            deleted.push(ref);
        } catch (error) {
            logger.warn({ error, ref }, "Failed to cleanup orphan media ref");
        }
    }

    return deleted;
}

/** 收集某用户关联的所有外部媒体引用（注销账号前调用） */
export async function collectUserMediaRefs(userId: string): Promise<string[]> {
    const refs = new Set<string>();
    const add = (value: string | null | undefined) => {
        if (value && isMediaRef(value)) refs.add(value);
    };

    const [indexed, items, sheets, records] = await Promise.all([
        prisma.mediaRefIndex.findMany({ where: { userId }, select: { mediaRef: true } }),
        prisma.errorItem.findMany({
            where: { userId },
            select: { originalImageUrl: true, figureImage: true, figureUploadImage: true },
        }),
        prisma.examAnswerSheet.findMany({
            where: { userId },
            select: { image: true, crops: { select: { image: true } } },
        }),
        prisma.practiceRecord.findMany({
            where: { userId, originalImageUrl: { startsWith: "media:" } },
            select: { originalImageUrl: true },
        }),
    ]);

    for (const row of indexed) add(row.mediaRef);
    for (const item of items) {
        add(item.originalImageUrl);
        add(item.figureImage);
        add(item.figureUploadImage);
    }
    for (const sheet of sheets) {
        add(sheet.image);
        for (const crop of sheet.crops) add(crop.image);
    }
    for (const rec of records) add(rec.originalImageUrl);

    return [...refs];
}

/** 收集全站外部媒体引用（系统重置前调用） */
export async function collectAllExternalMediaRefs(): Promise<string[]> {
    const refs = new Set<string>();
    const add = (value: string | null | undefined) => {
        if (value && isMediaRef(value)) refs.add(value);
    };

    const [indexed, items, questions, sheets, crops, records] = await Promise.all([
        prisma.mediaRefIndex.findMany({ select: { mediaRef: true } }),
        prisma.errorItem.findMany({
            where: {
                OR: [
                    { originalImageUrl: { startsWith: "media:" } },
                    { figureImage: { startsWith: "media:" } },
                    { figureUploadImage: { startsWith: "media:" } },
                ],
            },
            select: { originalImageUrl: true, figureImage: true, figureUploadImage: true },
        }),
        prisma.examQuestion.findMany({
            where: {
                OR: [
                    { figureImage: { startsWith: "media:" } },
                    { figureUploadImage: { startsWith: "media:" } },
                ],
            },
            select: { figureImage: true, figureUploadImage: true },
        }),
        prisma.examAnswerSheet.findMany({
            where: { image: { startsWith: "media:" } },
            select: { image: true },
        }),
        prisma.examAnswerCrop.findMany({
            where: { image: { startsWith: "media:" } },
            select: { image: true },
        }),
        prisma.practiceRecord.findMany({
            where: { originalImageUrl: { startsWith: "media:" } },
            select: { originalImageUrl: true },
        }),
    ]);

    for (const row of indexed) add(row.mediaRef);
    for (const item of items) {
        add(item.originalImageUrl);
        add(item.figureImage);
        add(item.figureUploadImage);
    }
    for (const q of questions) {
        add(q.figureImage);
        add(q.figureUploadImage);
    }
    for (const s of sheets) add(s.image);
    for (const c of crops) add(c.image);
    for (const r of records) add(r.originalImageUrl);

    return [...refs];
}

/**
 * 索引优先的媒体访问鉴权：
 * 1. 优先查询 `MediaRefIndex`（走 `mediaRef` B-Tree 索引，O(1) 替代 5 表全表扫描）；
 * 2. 若历史数据尚未入索引，回退一次 5 表校验并在命中后自动惰性回填索引。
 */
export async function canAccessMediaRefIndexed(userId: string, ref: string): Promise<boolean> {
    const access = await getNotebookAccessSets(userId);
    const readIdSet = new Set(access.readIds);

    const indexedRows = await prisma.mediaRefIndex.findMany({
        where: { mediaRef: ref },
        select: { userId: true, subjectId: true },
    });

    if (indexedRows.length > 0) {
        return indexedRows.some(
            (row) => row.userId === userId || (row.subjectId != null && readIdSet.has(row.subjectId)),
        );
    }

    // 历史未建索引数据回退扫描一次，并惰性回填 MediaRefIndex
    const errorItem = await prisma.errorItem.findFirst({
        where: {
            AND: [
                accessibleErrorItemWhere(userId, access.readIds),
                {
                    OR: [
                        { originalImageUrl: ref },
                        { figureImage: ref },
                        { figureUploadImage: ref },
                    ],
                },
            ],
        },
        select: { id: true, userId: true, subjectId: true },
    });
    if (errorItem) {
        await registerMediaRef({
            mediaRef: ref,
            userId: errorItem.userId,
            subjectId: errorItem.subjectId,
            entity: "error_item",
            entityId: errorItem.id,
        });
        return true;
    }

    const examQuestion = await prisma.examQuestion.findFirst({
        where: {
            paper: { userId },
            OR: [{ figureImage: ref }, { figureUploadImage: ref }],
        },
        select: { id: true },
    });
    if (examQuestion) {
        await registerMediaRef({ mediaRef: ref, userId, entity: "exam_question", entityId: examQuestion.id });
        return true;
    }

    const answerSheet = await prisma.examAnswerSheet.findFirst({
        where: { userId, image: ref },
        select: { id: true },
    });
    if (answerSheet) {
        await registerMediaRef({ mediaRef: ref, userId, entity: "exam_answer_sheet", entityId: answerSheet.id });
        return true;
    }

    const answerCrop = await prisma.examAnswerCrop.findFirst({
        where: { image: ref, sheet: { userId } },
        select: { id: true },
    });
    if (answerCrop) {
        await registerMediaRef({ mediaRef: ref, userId, entity: "exam_answer_crop", entityId: answerCrop.id });
        return true;
    }

    const practiceRecord = await prisma.practiceRecord.findFirst({
        where: { userId, originalImageUrl: ref },
        select: { id: true },
    });
    if (practiceRecord) {
        await registerMediaRef({ mediaRef: ref, userId, entity: "practice_record", entityId: practiceRecord.id });
        return true;
    }

    return false;
}
