import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAppTimeZone } from "@/lib/config";
import { formatDateTime } from "@/lib/date-time";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { findBucketIndex, parseStatsRange, resolveStatsRange } from "@/lib/stats/stats-range";
import { resolveStatsSubjectId, practiceSubjectWhere, EXCLUDE_DUPLICATE_IMPORT } from "@/lib/stats/stats-filter";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";

const logger = createLogger('api:stats:practice');
const PRACTICE_RECORD_BATCH_SIZE = 500;

export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    const userId = user.id;

    try {
        const now = new Date();
        const timeZone = getAppTimeZone();
        const url = new URL(req.url);
        const range = parseStatsRange(url.searchParams.get('range'));
        const subjectIdParam = url.searchParams.get('subjectId');

        // 校验 subjectId 是否属于当前用户；非法时当作未筛选
        const subject = await resolveStatsSubjectId(userId, subjectIdParam);
        const subjectId = subject?.id ?? null;
        const subjectName = subject?.name ?? null;

        // 构建基础查询条件
        const baseWhere: Prisma.PracticeRecordWhereInput = {
            userId,
            ...EXCLUDE_DUPLICATE_IMPORT,
            ...(subjectId && subjectName ? practiceSubjectWhere(subjectId, subjectName) : {}),
        };

        let earliest: Date | null = null;
        if (range === 'all') {
            // 仅 all 范围需要查最早记录作为分桶起点
            const earliestRecord = await prisma.practiceRecord.findFirst({
                where: baseWhere,
                select: { createdAt: true },
                orderBy: { createdAt: 'asc' },
            });
            earliest = earliestRecord?.createdAt ?? null;
        }

        const rangeInfo = resolveStatsRange(range, earliest, now, timeZone);

        // 时间范围筛选合并进 where
        const scopedWhere: Prisma.PracticeRecordWhereInput = {
            ...baseWhere,
            ...(rangeInfo.start ? { createdAt: { gte: rangeInfo.start } } : {}),
        };

        // 单次主键游标遍历：学科分布、趋势分桶、难度、活跃天数与总/答对/作答数都在批内累加
        const subjectCountMap = new Map<string, number>();
        const difficultyCountMap = new Map<string, number>();
        const chartData = rangeInfo.buckets.map(bucket => {
            const stats: { date: string; total: number; correct: number;[key: string]: number | string } = {
                date: bucket.label,
                total: 0,
                correct: 0,
            };
            return stats;
        });
        const activeDaysSet = new Set<string>();
        let totalRecords = 0;
        let correctRecords = 0;
        let attemptedRecords = 0;
        let cursorId: string | null = null;

        for (;;) {
            const batch: {
                id: string;
                createdAt: Date;
                result: string | null;
                isCorrect: boolean | null;
                difficulty: string | null;
                subject: string | null;
                errorItem: { subject: { name: string } | null } | null;
            }[] = await prisma.practiceRecord.findMany({
                where: scopedWhere,
                orderBy: { id: 'asc' },
                take: PRACTICE_RECORD_BATCH_SIZE,
                ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
                select: {
                    id: true,
                    createdAt: true,
                    result: true,
                    isCorrect: true,
                    difficulty: true,
                    subject: true,
                    // 学科分布优先取关联错题当前学科名（学科改名后与错题统计一致），回退记录快照
                    errorItem: { select: { subject: { select: { name: true } } } },
                },
            });
            if (batch.length === 0) break;

            for (const record of batch) {
                totalRecords += 1;
                const isCorrect = record.result === 'correct' || (record.result === null && record.isCorrect === true);
                if (isCorrect) correctRecords += 1;
                if (record.result === 'correct' || record.result === 'wrong' || (record.result === null && record.isCorrect !== null)) {
                    attemptedRecords += 1;
                }

                const name = record.errorItem?.subject?.name || record.subject || 'Unknown';
                subjectCountMap.set(name, (subjectCountMap.get(name) ?? 0) + 1);

                const difficulty = record.difficulty || 'Unknown';
                difficultyCountMap.set(difficulty, (difficultyCountMap.get(difficulty) ?? 0) + 1);

                const bucketIndex = findBucketIndex(rangeInfo.buckets, record.createdAt);
                if (bucketIndex >= 0) {
                    const stats = chartData[bucketIndex];
                    stats.total += 1;
                    if (isCorrect) stats.correct += 1;
                    stats[difficulty] = (typeof stats[difficulty] === 'number' ? stats[difficulty] : 0) + 1;
                }

                activeDaysSet.add(formatDateTime(record.createdAt, 'yyyy-MM-dd', timeZone));
            }

            cursorId = batch[batch.length - 1].id;
            if (batch.length < PRACTICE_RECORD_BATCH_SIZE) break;
        }

        const subjectStats = Array.from(subjectCountMap, ([name, value]) => ({ name, value }));
        const difficultyStats = Array.from(difficultyCountMap, ([name, value]) => ({ name, value }));
        const activeDays = activeDaysSet.size;

        return NextResponse.json({
            subjectStats,
            activityStats: chartData,
            difficultyStats,
            overallStats: {
                total: totalRecords,
                correct: correctRecords,
                attempted: attemptedRecords,
                rate: attemptedRecords > 0 ? (correctRecords / attemptedRecords * 100).toFixed(1) : 0
            },
            activeDays,
            range: rangeInfo.range,
            granularity: rangeInfo.granularity,
            ...(subjectId ? { subjectId, subjectName } : {}),
        });

    } catch (error) {
        logger.error({ error }, 'Error fetching practice stats');
        return internalError("Failed to fetch stats");
    }
});
