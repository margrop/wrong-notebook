import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAppTimeZone } from "@/lib/config";
import { getDayRange } from "@/lib/date-time";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getMasteryThreshold } from "@/lib/mastery";
import { parseStatsRange, getRangeStart } from "@/lib/stats/stats-range";
import { resolveStatsSubjectId } from "@/lib/stats/stats-filter";
import { accessibleErrorItemOwnerOrShareWhere } from "@/lib/notebook-access";
import { createWeakTagAccumulator } from "@/lib/tags/weak-tags";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";

const logger = createLogger('api:stats:weak-tags');
const WEAK_TAG_ITEM_BATCH_SIZE = 500;

/**
 * GET /api/stats/weak-tags?range=&subjectId=
 * 错题统计「薄弱知识点」排行：按（学科、体系、标签名）聚合，排序取前 10。
 * 范围指错题创建时间，口径与 /api/analytics 一致。
 */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    const userId = user.id;

    try {
        const now = new Date();
        const timeZone = getAppTimeZone();
        const url = new URL(req.url);
        const range = parseStatsRange(url.searchParams.get('range'));
        const subjectIdParam = url.searchParams.get('subjectId');
        // 统计口径：默认整题；scope=sub 按逐问知识点与逐问作答证据
        const scope = url.searchParams.get('scope') === 'sub' ? 'sub' : 'item';

        const subject = await resolveStatsSubjectId(userId, subjectIdParam);
        const subjectId = subject?.id ?? null;

        const rangeStart = getRangeStart(range, now, timeZone);
        // 近 30 天窗口：[29 天前的零点, 明日零点)
        const recentStart = getDayRange(now, timeZone, -29).start;
        const recentEnd = getDayRange(now, timeZone, 1).end;

        const masteryThreshold = await getMasteryThreshold(userId);

        // 批内直接累加进聚合器，不再把全部错题攒成数组
        const accumulator = createWeakTagAccumulator({ masteryThreshold, scope, recentStart, recentEnd });
        const where = {
            ...accessibleErrorItemOwnerOrShareWhere(userId),
            ...(subjectId ? { subjectId } : {}),
            ...(rangeStart ? { createdAt: { gte: rangeStart } } : {}),
        };
        // 主键游标分批读取轻字段，避免 OFFSET 重扫与超大关系查询。
        let cursorId: string | null = null;
        for (;;) {
            if (scope === 'sub') {
                // 小问口径需要逐问标签与全量作答证据；有逐问结果时只认对应小问
                const items: {
                    id: string;
                    subjectId: string | null;
                    subject: { name: string; tagSet: string } | null;
                    masteryProbability: number | null;
                    tags: { name: string; tagSet: string }[];
                    subQuestions: string | null;
                    practiceRecords: { result: string | null; difficulty: string | null; subResults: string | null; source: string | null; createdAt: Date }[];
                }[] = await prisma.errorItem.findMany({
                    where,
                    orderBy: { id: 'asc' },
                    take: WEAK_TAG_ITEM_BATCH_SIZE,
                    ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
                    select: {
                        id: true,
                        subjectId: true,
                        subject: { select: { name: true, tagSet: true } },
                        masteryProbability: true,
                        tags: { select: { name: true, tagSet: true } },
                        subQuestions: true,
                        practiceRecords: {
                            where: {
                                userId,
                                result: { in: ['correct', 'wrong', 'not_attempted'] },
                            },
                            select: { result: true, difficulty: true, subResults: true, source: true, createdAt: true },
                        },
                    },
                });
                accumulator.add(items.map(item => ({
                    id: item.id,
                    subjectId: item.subjectId,
                    subjectName: item.subject?.name ?? null,
                    masteryProbability: item.masteryProbability,
                    tags: item.tags,
                    practiceRecordCount: 0,
                    recentResults: [],
                    subQuestions: item.subQuestions,
                    subjectTagSet: item.subject?.tagSet ?? null,
                    practiceHistory: item.practiceRecords.map(record => ({
                        result: record.result,
                        difficulty: record.difficulty,
                        subResults: record.subResults,
                        source: record.source,
                        createdAt: record.createdAt,
                    })),
                })));
                cursorId = items[items.length - 1]?.id ?? null;
                if (items.length < WEAK_TAG_ITEM_BATCH_SIZE) break;
            } else {
                const items: {
                    id: string;
                    subjectId: string | null;
                    subject: { name: string } | null;
                    masteryProbability: number | null;
                    tags: { name: string; tagSet: string }[];
                    _count: { practiceRecords: number };
                    practiceRecords: { result: string | null; source: string | null }[];
                }[] = await prisma.errorItem.findMany({
                    where,
                    orderBy: { id: 'asc' },
                    take: WEAK_TAG_ITEM_BATCH_SIZE,
                    ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
                    select: {
                        id: true,
                        subjectId: true,
                        subject: { select: { name: true } },
                        masteryProbability: true,
                        tags: { select: { name: true, tagSet: true } },
                        _count: { select: { practiceRecords: { where: { result: { not: null }, userId } } } },
                        practiceRecords: {
                            where: {
                                userId,
                                result: { in: ['correct', 'wrong', 'not_attempted'] },
                                createdAt: { gte: recentStart, lt: recentEnd },
                            },
                            select: { result: true, source: true },
                        },
                    },
                });
                accumulator.add(items.map(item => ({
                    id: item.id,
                    subjectId: item.subjectId,
                    subjectName: item.subject?.name ?? null,
                    masteryProbability: item.masteryProbability,
                    tags: item.tags,
                    practiceRecordCount: item._count.practiceRecords,
                    recentResults: item.practiceRecords
                        .filter(record => record.source !== 'duplicate_import')
                        .map(record => record.result),
                })));
                cursorId = items[items.length - 1]?.id ?? null;
                if (items.length < WEAK_TAG_ITEM_BATCH_SIZE) break;
            }
        }

        const weakTags = accumulator.result(10);

        return NextResponse.json({
            weakTags,
            range,
            scope,
            ...(subjectId ? { subjectId, subjectName: subject?.name } : {}),
        });
    } catch (error) {
        logger.error({ error }, 'Error fetching weak tags');
        return internalError("Failed to fetch weak tags");
    }
});
