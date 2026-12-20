import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, badRequest } from "@/lib/api-errors";
import { getAppTimeZone } from "@/lib/config";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/constants/pagination";
import { reviewDueQuerySchema } from "@/lib/schemas/practice";
import { createLogger } from "@/lib/logger";
import { getMasteryThreshold } from "@/lib/mastery";
import { PRACTICE_RECORD_COUNT, masteryStatusOf } from "@/lib/mastery-status";
import { prisma } from "@/lib/prisma";
import { findDueReviewEntries } from "@/lib/review-due";

/** 复习卡片与顺序复习所需字段；不读取原图、动画等大字段，原图走图片接口懒加载 */
const REVIEW_DUE_SELECT = {
    id: true,
    shortId: true,
    seqNo: true,
    subjectId: true,
    questionText: true,
    answerText: true,
    analysis: true,
    figureSvg: true,
    figureSource: true,
    figureScale: true,
    figureAlign: true,
    subQuestions: true,
    masteryLevel: true,
    masteryProbability: true,
    masterySource: true,
    createdAt: true,
    updatedAt: true,
    hasFigure: true,
    questionType: true,
    mistakeStatus: true,
    knowledgePoints: true,
    difficultyStars: true,
    tags: { select: { name: true } },
    _count: PRACTICE_RECORD_COUNT,
} satisfies Prisma.ErrorItemSelect;

const logger = createLogger('api:review:due');

/** 今日待复习：按作答历史推算到期的错题，最早到期的排在前面 */
async function handleGet(req: Request, { user }: AuthenticatedContext) {
    const { searchParams } = new URL(req.url);
    const parsedQuery = reviewDueQuerySchema.safeParse({
        subjectId: searchParams.get("subjectId") ?? undefined,
        page: searchParams.get("page") ?? undefined,
        pageSize: searchParams.get("pageSize") ?? undefined,
        countOnly: searchParams.get("countOnly") ?? undefined,
    });
    if (!parsedQuery.success) {
        return badRequest("Invalid query parameters");
    }
    const { subjectId } = parsedQuery.data;
    const page = Math.max(1, parsedQuery.data.page ?? 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(MIN_PAGE_SIZE, parsedQuery.data.pageSize ?? DEFAULT_PAGE_SIZE));
    const countOnly = parsedQuery.data.countOnly === 'true';

    try {
        const timeZone = getAppTimeZone();
        const masteryThreshold = await getMasteryThreshold(user.id);
        const due = await findDueReviewEntries(user.id, { subjectId, timeZone });

        const totalPages = Math.ceil(due.length / pageSize);
        // 首页角标只需数量：跳过详情查询，响应体积 < 1KB
        if (countOnly) {
            return NextResponse.json({ items: [], total: due.length, page, pageSize, totalPages });
        }

        const pageEntries = due.slice((page - 1) * pageSize, page * pageSize);
        const pageIds = pageEntries.map(({ id }) => id);
        const [items, imageRows] = await Promise.all([
            prisma.errorItem.findMany({
                where: { id: { in: pageIds } },
                select: REVIEW_DUE_SELECT,
            }),
            // 只查 id 判断原图是否存在，不读取 base64 内容
            prisma.errorItem.findMany({
                where: { id: { in: pageIds }, originalImageUrl: { not: '' } },
                select: { id: true },
            }),
        ]);
        const itemById = new Map(items.map((item) => [item.id, item]));
        const imageIds = new Set(imageRows.map((row) => row.id));

        return NextResponse.json({
            items: pageEntries.flatMap(({ id, plan }) => {
                const found = itemById.get(id);
                if (!found) return [];
                const { _count, ...item } = found;
                return [{
                    ...item,
                    hasOriginalImage: imageIds.has(id),
                    masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, masteryThreshold, item.masterySource, item.masteryLevel),
                    reviewStage: plan.stage,
                    nextReviewAt: plan.nextReviewAt,
                }];
            }),
            total: due.length,
            page,
            pageSize,
            totalPages,
        });
    } catch (error) {
        logger.error({ error }, 'Failed to list due reviews');
        return internalError("Failed to list due reviews");
    }
}

export const GET = withUser(handleGet);
