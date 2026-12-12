import { NextResponse } from "next/server";
import { z } from "zod";
import { notFound, validationError, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { recordExamResults } from "@/lib/exam/exam";
import { PRACTICE_RESULTS, scheduleMasteryEvaluation } from "@/lib/mastery";
import { getWritableErrorItemIds } from "@/lib/notebook-access";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";

const logger = createLogger('api:exams:results');

const resultsSchema = z.object({
    takenAt: z.string().datetime({ offset: true }).optional(),
    results: z.array(z.object({
        questionId: z.string().min(1),
        cropId: z.string().min(1).max(200).optional(),
        comment: z.string().max(5000).optional(),
        // 整题结果；提供逐小问结果时由服务端汇总，可省略
        result: z.enum(PRACTICE_RESULTS as ['correct', 'wrong', 'not_attempted']).nullable().optional(),
        // 逐小问结果：按 index 对应题干中的小问
        subResults: z.array(z.unknown()).max(10).optional(),
        // 本次作答的整题得分；有小问结果时以各小问得分之和为准
        score: z.number().min(0).max(1000).optional(),
    })).min(1).max(100),
});

/**
 * POST /api/exams/:id/results
 * 录入一次试卷结果（同一题可多次录入），写入原题的举一反三记录并触发掌握概率重新评估
 */
export const POST = withUser(async (
    req: Request,
    { user, params }: AuthenticatedContext & { params: Promise<{ id: string }> }
) => {
    const { id } = await params;

    try {
        const parsed = resultsSchema.safeParse(await req.json());
        if (!parsed.success) {
            return validationError("Invalid exam results", parsed.error.issues);
        }

        const takenAt = parsed.data.takenAt ? new Date(parsed.data.takenAt) : new Date();
        const affected = await recordExamResults(id, user.id, takenAt, parsed.data.results);
        // 只读或被移除成员录分时不得覆写共享错题本所有者的掌握度
        const writableAffected = await getWritableErrorItemIds(user.id, affected);
        if (writableAffected.length > 0) scheduleMasteryEvaluation(writableAffected);

        return NextResponse.json({ success: true, affectedCount: affected.length });
    } catch (error) {
        if (error instanceof Error && error.message === 'EXAM_NOT_FOUND') {
            return notFound("Exam paper not found");
        }
        if (error instanceof Error && error.message === 'CROP_CHANGED') {
            return NextResponse.json({ error: 'CROP_CHANGED' }, { status: 409 });
        }
        if (error instanceof Error && error.message === 'SUB_RESULTS_INVALID') {
            return validationError("Invalid sub question results", [{ code: 'sub_results_invalid', path: ['subResults'], message: 'Sub question results do not match the question' }]);
        }
        logger.error({ error }, 'Error recording exam results');
        return internalError("Failed to record exam results", { error, scope: "api:exams" });
    }
});
