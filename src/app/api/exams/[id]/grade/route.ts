import { NextResponse } from "next/server";
import { z } from "zod";
import { createErrorResponse, notFound, validationError, internalError } from "@/lib/api-errors";
import type { ErrorCodeType } from "@/lib/error-codes";
import { createLogger } from "@/lib/logger";
import { gradeExamQuestions } from "@/lib/exam/exam-grading";
import { withUser } from "@/lib/api-handler";
import { withRecoverableResponse } from "@/lib/recoverable-response";
import type { AuthenticatedContext } from "@/lib/api-handler";

const logger = createLogger('api:exams:grade');

/** 单次批量批改的题目数上限，与组卷上限一致 */
const MAX_GRADE_QUESTIONS = 50;

const gradeSchema = z.object({
    // 指定题目；省略时批改本卷所有已生成且已有作答切图的题
    questionIds: z.array(z.string().min(1).max(200)).min(1).max(MAX_GRADE_QUESTIONS).optional(),
    preview: z.boolean().optional(),
    forceSingle: z.boolean().optional(),
    language: z.enum(['zh', 'en']).optional(),
}).strict();

/**
 * POST /api/exams/:id/grade
 * 逐题并发 AI 批改已切出的作答照片：成功即写入作答记录，失败返回单题状态码；
 * 单题重试复用本接口（questionIds 只带一题）。
 */
async function handlePost(req: Request, { user, params }: AuthenticatedContext & { params: Promise<{ id: string }> }) {
    const { id } = await params;
    try {
        const parsed = gradeSchema.safeParse(await req.json());
        if (!parsed.success) {
            return validationError("Invalid exam grading request", parsed.error.issues);
        }

        const result = await gradeExamQuestions({
            paperId: id,
            userId: user.id,
            user,
            questionIds: parsed.data.questionIds,
            preview: parsed.data.preview,
            forceSingle: parsed.data.forceSingle && parsed.data.questionIds?.length === 1,
            language: parsed.data.language,
        });

        // 一题都没批成且原因是额度/授权时，按原状态返回，前端可显示明确提示
        if (result.graded.length === 0 && result.quotaCode) {
            const status = result.quotaCode === 'AI_CONSENT_REQUIRED' ? 403 : 429;
            return createErrorResponse(result.quotaCode, status, result.quotaCode as ErrorCodeType);
        }

        return NextResponse.json(result);
    } catch (error) {
        if (error instanceof Error && error.message === 'EXAM_NOT_FOUND') {
            return notFound("Exam paper not found");
        }
        logger.error({ error }, 'Error grading exam answers');
        return internalError("Failed to grade exam answers", { error, scope: "api:exams" });
    }
}

/** 耗时 AI 请求：浏览器中断连接后，前端可通过 /api/requests/:id 取回响应 */
export const POST = withRecoverableResponse(withUser(handlePost));
