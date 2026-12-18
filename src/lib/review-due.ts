import "server-only";

import type { Prisma, PrismaClient } from "@prisma/client";
import { getAppTimeZone } from "@/lib/config";
import { getDayRange } from "@/lib/date-time";
import { runSerializedBatchTransaction } from "@/lib/db-write-queue";
import { prisma } from "@/lib/prisma";
import { getNotebookAccessSets } from "@/lib/notebook-access";
import { getReviewPlan, isReviewDue } from "@/lib/review-schedule";
import type { ReviewPlan, ReviewRecord } from "@/lib/review-schedule";

/** 参与复习计划的作答结果（未作答的记录不影响计划） */
const ANSWERED_RESULTS = ["correct", "wrong"];
const REVIEW_ITEM_BATCH_SIZE = 500;

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface DueReviewEntry {
    id: string;
    plan: ReviewPlan;
}

export interface DueReviewPaperEntry extends DueReviewEntry {
    shortId: string | null;
    questionType: string | null;
    subjectId: string | null;
    hasQuestionText: boolean;
}

export interface FindDueReviewOptions {
    subjectId?: string;
    timeZone: string;
    now?: Date;
}

/**
 * 同步更新单道错题的物化下次复习时间与档位。
 * 在写入作答记录（PracticeRecord）后调用，保证「今日待复习」索引实时准确。
 */
export async function syncErrorItemReviewSchedule(
    errorItemId: string,
    timeZone: string = getAppTimeZone(),
    client: DbClient = prisma,
): Promise<void> {
    const item = await client.errorItem.findUnique({
        where: { id: errorItemId },
        select: { id: true, userId: true, createdAt: true },
    });
    if (!item?.id || !(item.createdAt instanceof Date)) return;

    const answeredRecords = await client.practiceRecord.findMany({
        where: {
            userId: item.userId,
            errorItemId: item.id,
            result: { in: ANSWERED_RESULTS },
        },
        select: { result: true, createdAt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    const plan = getReviewPlan(item.createdAt, answeredRecords, timeZone);
    await client.errorItem.update({
        where: { id: item.id },
        data: {
            nextReviewAt: plan.nextReviewAt,
            reviewStage: plan.stage,
            reviewTimeZone: timeZone,
        },
    });
}

/**
 * 批量失效指定错题的物化复习索引（例如清空练习记录后，下次查询时自动重算）。
 */
export async function invalidateReviewScheduleForItems(
    errorItemIds: string[],
    client: DbClient = prisma,
): Promise<void> {
    if (errorItemIds.length === 0) return;
    await client.errorItem.updateMany({
        where: { id: { in: errorItemIds } },
        data: { reviewTimeZone: null },
    });
}

/**
 * 惰性补齐当前用户尚未物化（或时区变更）的自有错题到期索引。
 * 已同步的记录带有 `reviewTimeZone === timeZone`，后续查询零扫描跳过。
 */
async function backfillOwnedReviewSchedules(userId: string, timeZone: string): Promise<void> {
    for (;;) {
        const unsynced = await prisma.errorItem.findMany({
            where: {
                userId,
                OR: [{ reviewTimeZone: null }, { reviewTimeZone: { not: timeZone } }],
            },
            orderBy: { id: "asc" },
            take: REVIEW_ITEM_BATCH_SIZE,
            select: { id: true, createdAt: true },
        });
        if (unsynced.length === 0) break;

        const answeredRecords = await prisma.practiceRecord.findMany({
            where: {
                userId,
                errorItemId: { in: unsynced.map((item) => item.id) },
                result: { in: ANSWERED_RESULTS },
            },
            select: { errorItemId: true, result: true, createdAt: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });

        const recordsByItem = new Map<string, ReviewRecord[]>();
        for (const { errorItemId, result, createdAt } of answeredRecords) {
            if (!errorItemId) continue;
            const records = recordsByItem.get(errorItemId) ?? [];
            records.push({ result, createdAt });
            recordsByItem.set(errorItemId, records);
        }

        await runSerializedBatchTransaction(() =>
            unsynced.map((item) => {
                const plan = getReviewPlan(item.createdAt, recordsByItem.get(item.id) ?? [], timeZone);
                return prisma.errorItem.update({
                    where: { id: item.id },
                    data: {
                        nextReviewAt: plan.nextReviewAt,
                        reviewStage: plan.stage,
                        reviewTimeZone: timeZone,
                    },
                });
            }),
        );
        if (unsynced.length < REVIEW_ITEM_BATCH_SIZE) break;
    }
}

/**
 * 计算共享错题本中（他人创建的）错题的到期条目。
 */
async function findSharedDueReviewEntries(
    userId: string,
    sharedSubjectIds: string[],
    { subjectId, timeZone, now = new Date() }: FindDueReviewOptions,
): Promise<DueReviewEntry[]> {
    const targetSubjectIds = subjectId
        ? sharedSubjectIds.filter((id) => id === subjectId)
        : sharedSubjectIds;
    if (targetSubjectIds.length === 0) return [];

    const due: DueReviewEntry[] = [];
    let cursorId: string | null = null;

    for (;;) {
        const candidates: { id: string; createdAt: Date }[] = await prisma.errorItem.findMany({
            where: {
                userId: { not: userId },
                subjectId: { in: targetSubjectIds },
            },
            orderBy: { id: "asc" },
            take: REVIEW_ITEM_BATCH_SIZE,
            ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
            select: { id: true, createdAt: true },
        });
        if (candidates.length === 0) break;

        const answeredRecords = await prisma.practiceRecord.findMany({
            where: {
                userId,
                errorItemId: { in: candidates.map((item) => item.id) },
                result: { in: ANSWERED_RESULTS },
            },
            select: { errorItemId: true, result: true, createdAt: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });

        const recordsByItem = new Map<string, ReviewRecord[]>();
        for (const { errorItemId, result, createdAt } of answeredRecords) {
            if (!errorItemId) continue;
            const records = recordsByItem.get(errorItemId) ?? [];
            records.push({ result, createdAt });
            recordsByItem.set(errorItemId, records);
        }

        for (const item of candidates) {
            const plan = getReviewPlan(item.createdAt, recordsByItem.get(item.id) ?? [], timeZone);
            if (isReviewDue(plan, timeZone, now)) {
                due.push({ id: item.id, plan });
            }
        }
        cursorId = candidates[candidates.length - 1]?.id ?? null;
        if (candidates.length < REVIEW_ITEM_BATCH_SIZE) break;
    }

    return due;
}

/**
 * 计算当前用户今日待复习错题，按到期时间升序排列（最早到期的排在前面）。
 * 自有错题直接走 (userId, nextReviewAt) 索引查询，避免全表扫描与内存重算。
 */
export async function findDueReviewEntries(
    userId: string,
    { subjectId, timeZone, now = new Date() }: FindDueReviewOptions,
): Promise<DueReviewEntry[]> {
    await backfillOwnedReviewSchedules(userId, timeZone);

    const todayEnd = getDayRange(now, timeZone).end;
    const ownedDueRows = await prisma.errorItem.findMany({
        where: {
            userId,
            ...(subjectId ? { subjectId } : {}),
            nextReviewAt: { not: null, lt: todayEnd },
        },
        orderBy: [{ nextReviewAt: "asc" }, { id: "asc" }],
        select: { id: true, nextReviewAt: true, reviewStage: true },
    });

    const due: DueReviewEntry[] = ownedDueRows.map((row) => ({
        id: row.id,
        plan: {
            stage: row.reviewStage ?? 0,
            nextReviewAt: row.nextReviewAt,
        },
    }));

    const access = await getNotebookAccessSets(userId);
    if (access.readIds.length > 0) {
        const sharedDue = await findSharedDueReviewEntries(userId, access.readIds, { subjectId, timeZone, now });
        due.push(...sharedDue);
        due.sort((a, b) => a.plan.nextReviewAt!.getTime() - b.plan.nextReviewAt!.getTime());
    }

    return due;
}

/**
 * 为「今日复习一键生成纸质复习卷」补齐到期题目的元信息（按到期顺序返回）。
 */
export async function findDueReviewPaperEntries(
    userId: string,
    options: FindDueReviewOptions,
): Promise<DueReviewPaperEntry[]> {
    const due = await findDueReviewEntries(userId, options);
    if (due.length === 0) return [];

    const metaById = new Map<string, {
        shortId: string | null;
        questionType: string | null;
        subjectId: string | null;
        questionText: string | null;
    }>();

    for (let start = 0; start < due.length; start += REVIEW_ITEM_BATCH_SIZE) {
        const batchIds = due.slice(start, start + REVIEW_ITEM_BATCH_SIZE).map((entry) => entry.id);
        const rows = await prisma.errorItem.findMany({
            where: { id: { in: batchIds } },
            select: {
                id: true,
                shortId: true,
                questionType: true,
                subjectId: true,
                questionText: true,
            },
        });
        for (const row of rows) metaById.set(row.id, row);
    }

    return due.flatMap((entry) => {
        const meta = metaById.get(entry.id);
        if (!meta) return [];
        return [{
            ...entry,
            shortId: meta.shortId,
            questionType: meta.questionType,
            subjectId: meta.subjectId,
            hasQuestionText: Boolean(meta.questionText?.trim()),
        }];
    });
}

/**
 * 按错题本汇总当前用户今日待复习题数，供错题本列表页卡片角标展示。
 * 自有错题直接走 (userId, subjectId, nextReviewAt) 索引分组聚合。
 */
export async function countDueReviewBySubject(
    userId: string,
    { timeZone, now = new Date() }: Omit<FindDueReviewOptions, "subjectId">,
): Promise<Map<string, number>> {
    await backfillOwnedReviewSchedules(userId, timeZone);

    const todayEnd = getDayRange(now, timeZone).end;
    const grouped = await prisma.errorItem.groupBy({
        by: ["subjectId"],
        where: {
            userId,
            subjectId: { not: null },
            nextReviewAt: { not: null, lt: todayEnd },
        },
        _count: { _all: true },
    });

    const counts = new Map<string, number>();
    for (const row of grouped) {
        if (row.subjectId) {
            counts.set(row.subjectId, row._count._all);
        }
    }

    const access = await getNotebookAccessSets(userId);
    if (access.readIds.length > 0) {
        let cursorId: string | null = null;
        for (;;) {
            const candidates: { id: string; subjectId: string | null; createdAt: Date }[] = await prisma.errorItem.findMany({
                where: { userId: { not: userId }, subjectId: { in: access.readIds } },
                orderBy: { id: "asc" },
                take: REVIEW_ITEM_BATCH_SIZE,
                ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
                select: { id: true, subjectId: true, createdAt: true },
            });
            if (candidates.length === 0) break;

            const answeredRecords = await prisma.practiceRecord.findMany({
                where: {
                    userId,
                    errorItemId: { in: candidates.map((item) => item.id) },
                    result: { in: ANSWERED_RESULTS },
                },
                select: { errorItemId: true, result: true, createdAt: true },
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            });

            const recordsByItem = new Map<string, ReviewRecord[]>();
            for (const { errorItemId, result, createdAt } of answeredRecords) {
                if (!errorItemId) continue;
                const records = recordsByItem.get(errorItemId) ?? [];
                records.push({ result, createdAt });
                recordsByItem.set(errorItemId, records);
            }

            for (const item of candidates) {
                if (!item.subjectId) continue;
                const plan = getReviewPlan(item.createdAt, recordsByItem.get(item.id) ?? [], timeZone);
                if (isReviewDue(plan, timeZone, now)) {
                    counts.set(item.subjectId, (counts.get(item.subjectId) ?? 0) + 1);
                }
            }
            cursorId = candidates[candidates.length - 1]?.id ?? null;
            if (candidates.length < REVIEW_ITEM_BATCH_SIZE) break;
        }
    }

    return counts;
}
