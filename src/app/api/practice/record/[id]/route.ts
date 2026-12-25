import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, notFound, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { scheduleMasteryEvaluation } from "@/lib/mastery";
import { syncErrorItemReviewSchedule } from "@/lib/review-due";
import { serializeWrite } from "@/lib/db-write-queue";
import { getWritableErrorItemIds } from "@/lib/notebook-access";
import { MAX_SUB_RESULT_TEXT_LENGTH } from "@/lib/question/sub-results";

const logger = createLogger('api:practice:record:id');

type RouteContext = { params: Promise<{ id: string }> };

/** 人工修正判定：整题结果、得分或评语至少改一项 */
const updateSchema = z.object({
    result: z.enum(['correct', 'wrong', 'not_attempted']).optional(),
    score: z.number().min(0).max(1000)
        .refine((value) => Math.abs(value * 10 - Math.round(value * 10)) <= 1e-6, { message: "score allows at most one decimal place" })
        .nullable().optional(),
    comment: z.string().trim().max(MAX_SUB_RESULT_TEXT_LENGTH).nullable().optional(),
}).strict().refine(
    (data) => data.result !== undefined || data.score !== undefined || data.comment !== undefined,
    { message: "result, score or comment is required" },
);

/**
 * PATCH /api/practice/record/:id
 * 人工修正 AI 批改判定：更新整题结果、得分或评语，并重新评估原题掌握概率。
 */
export const PATCH = withUser<RouteContext>(async (req, ctx) => {
    const { user } = ctx;
    const { id } = await ctx.params;
    try {
        const parsed = updateSchema.safeParse(await req.json());
        if (!parsed.success) {
            return validationError("Invalid practice record update", parsed.error.issues);
        }

        const record = await prisma.practiceRecord.findUnique({
            where: { id },
            select: { userId: true, errorItemId: true, result: true },
        });
        if (!record || record.userId !== user.id) {
            return notFound("Practice record not found");
        }

        const result = parsed.data.result;
        const score = parsed.data.score;
        const comment = parsed.data.comment;
        await serializeWrite(() => prisma.practiceRecord.update({
            where: { id },
            data: {
                ...(result !== undefined ? { result, isCorrect: result === 'correct' } : {}),
                ...(score !== undefined ? { score: score === null ? null : Math.round(score * 10) / 10 } : {}),
                ...(comment !== undefined ? { mistakeAnalysis: comment === null ? null : comment.trim() || null } : {}),
            },
        }));
        if (record.errorItemId) {
            // 只读或被移除成员改删自己的练习记录时不得覆写他人错题的掌握度与复习索引
            const writableIds = await getWritableErrorItemIds(user.id, [record.errorItemId]);
            if (writableIds.length > 0) {
                scheduleMasteryEvaluation(writableIds);
                await syncErrorItemReviewSchedule(record.errorItemId).catch(() => undefined);
            }
        }

        return NextResponse.json({ success: true });
    } catch (error) {
        logger.error({ error }, 'Error updating practice record');
        return internalError("Failed to update practice record", { error, scope: "api:practice" });
    }
});

/**
 * DELETE /api/practice/record/:id
 * 删除一条举一反三记录（用于更正录错的结果），并重新评估原题掌握概率
 */
async function handleDelete(
    _req: Request,
    ctx: AuthenticatedContext & RouteContext
) {
    const { user } = ctx;
    const { id } = await ctx.params;

    const record = await prisma.practiceRecord.findUnique({ where: { id }, select: { userId: true, errorItemId: true } });
    if (!record || record.userId !== user.id) {
        return notFound("Practice record not found");
    }

    await serializeWrite(() => prisma.practiceRecord.delete({ where: { id } }));
    if (record.errorItemId) {
        // 只读或被移除成员删除自己的练习记录时不得覆写他人错题的掌握度与复习索引
        const writableIds = await getWritableErrorItemIds(user.id, [record.errorItemId]);
        if (writableIds.length > 0) {
            scheduleMasteryEvaluation(writableIds);
            await syncErrorItemReviewSchedule(record.errorItemId).catch(() => undefined);
        }
    }

    return NextResponse.json({ success: true });
}

export const DELETE = withUser<RouteContext>(async (req, ctx) => {
    try {
        return await handleDelete(req, ctx);
    } catch (error) {
        logger.error({ error }, 'Error deleting practice record');
        return internalError("Failed to delete practice record", { error, scope: "api:practice" });
    }
});
