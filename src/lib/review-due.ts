import "server-only";

import { prisma } from "@/lib/prisma";
import { accessibleErrorItemOwnerOrShareWhere } from "@/lib/notebook-access";
import { getReviewPlan, isReviewDue } from "@/lib/review-schedule";
import type { ReviewPlan, ReviewRecord } from "@/lib/review-schedule";

/** 参与复习计划的作答结果（未作答的记录不影响计划） */
const ANSWERED_RESULTS = ["correct", "wrong"];
const REVIEW_ITEM_BATCH_SIZE = 500;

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
 * 计算当前用户今日待复习错题，按到期时间升序排列（最早到期的排在前面）。
 * 仅读取 id 与 createdAt，避免扫描阶段加载题干等大字段。
 */
export async function findDueReviewEntries(
    userId: string,
    { subjectId, timeZone, now = new Date() }: FindDueReviewOptions,
): Promise<DueReviewEntry[]> {
    const due: DueReviewEntry[] = [];
    let cursorId: string | null = null;

    for (;;) {
        const candidates: { id: string; createdAt: Date }[] = await prisma.errorItem.findMany({
            where: { ...accessibleErrorItemOwnerOrShareWhere(userId), ...(subjectId ? { subjectId } : {}) },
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

    due.sort((a, b) => a.plan.nextReviewAt!.getTime() - b.plan.nextReviewAt!.getTime());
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
 */
export async function countDueReviewBySubject(
    userId: string,
    { timeZone, now = new Date() }: Omit<FindDueReviewOptions, "subjectId">,
): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    let cursorId: string | null = null;

    for (;;) {
        const candidates: { id: string; subjectId: string | null; createdAt: Date }[] = await prisma.errorItem.findMany({
            where: accessibleErrorItemOwnerOrShareWhere(userId),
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

    return counts;
}
