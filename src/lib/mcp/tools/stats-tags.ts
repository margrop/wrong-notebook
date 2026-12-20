import "server-only";

import type { KnowledgeTag, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/constants/pagination";
import { getAppTimeZone } from "@/lib/config";
import { getDayRange } from "@/lib/date-time";
import type { ExamLastResult } from "@/lib/exam/exam";
import { getMasteryThreshold } from "@/lib/mastery";
import { PRACTICE_RECORD_COUNT, masteryStatusOf, masteryStatusWhere } from "@/lib/mastery-status";
import { getReviewPlan, isReviewDue } from "@/lib/review-schedule";
import type { ReviewRecord } from "@/lib/review-schedule";
import { resolveStatsSubjectId } from "@/lib/stats/stats-filter";
import { getRangeStart, parseStatsRange } from "@/lib/stats/stats-range";
import type { StatsRange } from "@/lib/stats/stats-range";
import { buildWeakTags } from "@/lib/tags/weak-tags";
import type { WeakTagSourceItem } from "@/lib/tags/weak-tags";
import { McpToolError } from "./shared";

export interface ListTagsInput {
    subject: string;
    tagSet?: string;
    query?: string;
    flat?: boolean;
}

interface TagTreeNode {
    id: string;
    name: string;
    code: string | null;
    isSystem: boolean;
    children: TagTreeNode[];
}

function buildTagTree(tags: KnowledgeTag[]): TagTreeNode[] {
    const nodes = new Map<string, TagTreeNode>();
    const roots: TagTreeNode[] = [];
    for (const tag of tags) {
        nodes.set(tag.id, { id: tag.id, name: tag.name, code: tag.code, isSystem: tag.isSystem, children: [] });
    }
    for (const tag of tags) {
        const node = nodes.get(tag.id)!;
        const parent = tag.parentId ? nodes.get(tag.parentId) : undefined;
        if (parent) parent.children.push(node);
        else roots.push(node);
    }
    return roots;
}

export async function listTags(userId: string, input: ListTagsInput) {
    const tagSet = input.tagSet?.trim() || "default";
    const tags = await prisma.knowledgeTag.findMany({
        where: {
            subject: input.subject,
            tagSet,
            OR: [{ isSystem: true }, { userId }],
            ...(input.query ? { name: { contains: input.query } } : {}),
        },
        orderBy: [{ order: "asc" }, { name: "asc" }],
    });

    if (input.flat !== false) {
        const leaves = tags.filter((tag) => !tags.some((other) => other.parentId === tag.id));
        return {
            tags: leaves.map((tag) => {
                const parent = tag.parentId ? tags.find((item) => item.id === tag.parentId) : null;
                return {
                    id: tag.id,
                    name: tag.name,
                    isSystem: tag.isSystem,
                    parentId: tag.parentId,
                    parentName: parent?.name ?? null,
                };
            }),
        };
    }

    return { tags: buildTagTree(tags) };
}

export interface ListDueReviewsInput {
    notebookId?: string;
    /** 只选关联了该知识点标签的错题 */
    tag?: string;
    /** 按上次作答结果筛选：any 不限 / correct 上次答对 / wrong 上次答错（未作答不算任一） */
    lastResult?: ExamLastResult;
    page?: number;
    pageSize?: number;
}

/** 上次作答是否命中筛选：未作答的题在 correct/wrong 下都不算 */
function matchesLastResult(records: ReviewRecord[] | undefined, wanted: ExamLastResult): boolean {
    if (wanted === 'any') return true;
    const last = records?.[records.length - 1];
    if (!last) return false;
    return wanted === 'correct' ? last.result === 'correct' : last.result === 'wrong';
}

/** 今日待复习：按作答历史推算到期的错题，最早到期的排在前面 */
export async function listDueReviews(userId: string, input: ListDueReviewsInput) {
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(MIN_PAGE_SIZE, input.pageSize ?? DEFAULT_PAGE_SIZE));
    const timeZone = getAppTimeZone();
    const now = new Date();

    const [candidates, answeredRecords] = await Promise.all([
        prisma.errorItem.findMany({
            where: {
                userId,
                ...(input.notebookId ? { subjectId: input.notebookId } : {}),
                ...(input.tag ? { tags: { some: { name: input.tag } } } : {}),
            },
            select: { id: true, createdAt: true },
        }),
        prisma.practiceRecord.findMany({
            where: { userId, errorItemId: { not: null }, result: { in: ["correct", "wrong"] } },
            select: { errorItemId: true, result: true, createdAt: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        }),
    ]);

    const recordsByItem = new Map<string, ReviewRecord[]>();
    for (const { errorItemId, result, createdAt } of answeredRecords) {
        if (!errorItemId) continue;
        const records = recordsByItem.get(errorItemId);
        if (records) records.push({ result, createdAt });
        else recordsByItem.set(errorItemId, [{ result, createdAt }]);
    }

    const masteryThreshold = await getMasteryThreshold(userId);
    const due = candidates
        .map((item) => ({
            id: item.id,
            plan: getReviewPlan(item.createdAt, recordsByItem.get(item.id) ?? [], timeZone),
        }))
        .filter(({ plan }) => isReviewDue(plan, timeZone, now))
        .filter(({ id }) => matchesLastResult(recordsByItem.get(id), input.lastResult ?? 'any'))
        .sort((a, b) => a.plan.nextReviewAt!.getTime() - b.plan.nextReviewAt!.getTime());

    const pageEntries = due.slice((page - 1) * pageSize, page * pageSize);
    const items = await prisma.errorItem.findMany({
        where: { id: { in: pageEntries.map(({ id }) => id) } },
        select: {
            id: true,
            shortId: true,
            questionText: true,
            masteryLevel: true,
            masteryProbability: true,
            masterySource: true,
            createdAt: true,
            subject: { select: { id: true, name: true } },
            tags: { select: { id: true, name: true } },
            _count: PRACTICE_RECORD_COUNT,
        },
    });
    const itemById = new Map(items.map((item) => [item.id, item]));

    return {
        items: pageEntries.flatMap(({ id, plan }) => {
            const found = itemById.get(id);
            if (!found) return [];
            const { _count, ...item } = found;
            return [{
                ...item,
                masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, masteryThreshold, item.masterySource, item.masteryLevel),
                reviewStage: plan.stage,
                nextReviewAt: plan.nextReviewAt,
            }];
        }),
        total: due.length,
        page,
        pageSize,
        totalPages: Math.ceil(due.length / pageSize),
    };
}

/** 按主键游标分批读取薄弱标签聚合所需的轻字段，避免大错题本一次展开全部关系 */
async function collectWeakTagSources(
    where: Prisma.ErrorItemWhereInput,
    recentStart: Date,
    recentEnd: Date,
): Promise<WeakTagSourceItem[]> {
    const BATCH_SIZE = 500;
    const sourceItems: WeakTagSourceItem[] = [];
    let cursor: { id: string } | undefined;
    for (;;) {
        const items = await prisma.errorItem.findMany({
            where,
            orderBy: { id: "asc" },
            ...(cursor ? { cursor, skip: 1 } : {}),
            take: BATCH_SIZE,
            select: {
                id: true,
                subjectId: true,
                subject: { select: { name: true } },
                masteryProbability: true,
                tags: { select: { name: true, tagSet: true } },
                _count: PRACTICE_RECORD_COUNT,
                practiceRecords: {
                    where: {
                        result: { in: ["correct", "wrong", "not_attempted"] },
                        createdAt: { gte: recentStart, lt: recentEnd },
                    },
                    select: { result: true, source: true },
                },
            },
        });
        sourceItems.push(...items.map((item) => ({
            id: item.id,
            subjectId: item.subjectId,
            subjectName: item.subject?.name ?? null,
            masteryProbability: item.masteryProbability,
            tags: item.tags,
            practiceRecordCount: item._count.practiceRecords,
            recentResults: item.practiceRecords
                .filter((record) => record.source !== "duplicate_import")
                .map((record) => record.result),
        })));
        if (items.length < BATCH_SIZE) break;
        cursor = { id: items[items.length - 1].id };
    }
    return sourceItems;
}

export interface GetWeakTagsInput {
    notebookId?: string;
    range?: StatsRange;
    limit?: number;
}

/** 薄弱知识点排行：按错题创建时间范围与学科聚合，取未掌握数 > 0 的前 N 个 */
export async function getWeakTags(userId: string, input: GetWeakTagsInput) {
    let subjectId: string | null = null;
    if (input.notebookId) {
        const notebook = await prisma.subject.findFirst({
            where: { id: input.notebookId, userId },
            select: { id: true, name: true },
        });
        if (!notebook) {
            throw new McpToolError(`Notebook "${input.notebookId}" not found for this user`);
        }
        subjectId = notebook.id;
    }

    const now = new Date();
    const timeZone = getAppTimeZone();
    const range = parseStatsRange(input.range ?? null);
    const rangeStart = getRangeStart(range, now, timeZone);
    const recentStart = getDayRange(now, timeZone, -29).start;
    const recentEnd = getDayRange(now, timeZone, 1).end;
    const masteryThreshold = await getMasteryThreshold(userId);

    const sourceItems = await collectWeakTagSources({
        userId,
        ...(subjectId ? { subjectId } : {}),
        ...(rangeStart ? { createdAt: { gte: rangeStart } } : {}),
    }, recentStart, recentEnd);

    return {
        weakTags: buildWeakTags(sourceItems, { masteryThreshold }, Math.min(50, Math.max(1, input.limit ?? 10))),
        range,
    };
}

export interface GetMasteryStatsInput {
    notebookId?: string;
    gradeSemester?: string;
    tag?: string;
    range?: StatsRange;
    limit?: number;
}

/** 按学科、年级与知识点统计掌握分布与薄弱点（错题创建时间范围口径） */
export async function getMasteryStats(userId: string, input: GetMasteryStatsInput) {
    const subject = await resolveStatsSubjectId(userId, input.notebookId ?? null);
    if (input.notebookId && !subject) {
        throw new McpToolError(`Notebook "${input.notebookId}" not found for this user`);
    }

    const now = new Date();
    const timeZone = getAppTimeZone();
    const range = parseStatsRange(input.range ?? null);
    const rangeStart = getRangeStart(range, now, timeZone);
    const recentStart = getDayRange(now, timeZone, -29).start;
    const recentEnd = getDayRange(now, timeZone, 1).end;
    const masteryThreshold = await getMasteryThreshold(userId);

    const baseWhere: Prisma.ErrorItemWhereInput = {
        userId,
        ...(subject ? { subjectId: subject.id } : {}),
        ...(input.gradeSemester ? { gradeSemester: input.gradeSemester } : {}),
        ...(input.tag ? { tags: { some: { name: input.tag } } } : {}),
        ...(rangeStart ? { createdAt: { gte: rangeStart } } : {}),
    };

    const [total, newCount, reviewingCount, masteredCount, subjectGroups, gradeGroups, sourceItems] = await Promise.all([
        prisma.errorItem.count({ where: baseWhere }),
        prisma.errorItem.count({ where: { AND: [baseWhere, masteryStatusWhere('new', masteryThreshold)] } }),
        prisma.errorItem.count({ where: { AND: [baseWhere, masteryStatusWhere('reviewing', masteryThreshold)] } }),
        prisma.errorItem.count({ where: { AND: [baseWhere, masteryStatusWhere('mastered', masteryThreshold)] } }),
        prisma.errorItem.groupBy({ by: ['subjectId'], where: baseWhere, _count: { id: true } }),
        prisma.errorItem.groupBy({ by: ['gradeSemester'], where: baseWhere, _count: { id: true } }),
        collectWeakTagSources(baseWhere, recentStart, recentEnd),
    ]);

    const subjectIds = subjectGroups
        .map((group) => group.subjectId)
        .filter((id): id is string => id !== null);
    const subjects = await prisma.subject.findMany({
        where: { id: { in: subjectIds } },
        select: { id: true, name: true },
    });
    const subjectNameMap = new Map(subjects.map((item) => [item.id, item.name]));

    return {
        range,
        ...(subject ? { subjectId: subject.id, subjectName: subject.name } : {}),
        totals: {
            total,
            new: newCount,
            reviewing: reviewingCount,
            mastered: masteredCount,
            masteryRate: total > 0 ? Number(((masteredCount / total) * 100).toFixed(1)) : 0,
        },
        subjectDistribution: subjectGroups.map((group) => ({
            subjectId: group.subjectId,
            subjectName: group.subjectId ? (subjectNameMap.get(group.subjectId) ?? 'Unknown') : 'Unknown',
            count: group._count.id,
        })),
        gradeDistribution: gradeGroups.map((group) => ({
            gradeSemester: group.gradeSemester,
            count: group._count.id,
        })),
        weakTags: buildWeakTags(sourceItems, { masteryThreshold }, Math.min(50, Math.max(1, input.limit ?? 10))),
    };
}
