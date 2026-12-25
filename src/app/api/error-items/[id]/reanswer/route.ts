import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { notFound, badRequest, internalError, taskAlreadyRunning } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { describeQuestion, findRunningTask, reserveBackgroundTask, runReservedTask } from "@/lib/background-tasks";
import { resolveNotebookScope, SUBJECT_DISPLAY_NAMES } from "@/lib/notebook-scope";
import { consumeAiQuota } from "@/lib/ai-quota";
import { getActiveCustomQuestionTypes } from "@/lib/question/custom-question-type-store";
import { withRecoverableResponse } from "@/lib/recoverable-response";
import { reanswerSchema } from "@/lib/schemas/error-items";
import { trackReanswer } from "@/lib/telemetry/events";
import { canWriteNotebook, resolveErrorItemRole, subjectAccessSelect } from "@/lib/notebook-access";
import { resolveImageToDataUrl } from "@/lib/media/persist";
import { createSseResponse, wantsSseStream } from "@/lib/ai/sse";

const logger = createLogger('api:error-items:reanswer');

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/error-items/:id/reanswer
 * 根据题目文字（有原图时一并提供）让 AI 重新生成完整的答案和解析并保存；
 * 只覆盖答案和解析，知识点、错误解答、错因分析和难度保持不变。
 */
async function handlePost(
    req: Request,
    { user, params }: RouteContext & AuthenticatedContext
) {
    const { id } = await params;

    try {
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: {
                userId: true,
                shortId: true,
                questionText: true,
                originalImageUrl: true,
                gradeSemester: true,
                questionType: true,
                tags: { select: { name: true } },
                subject: { select: { name: true, stage: true, subjectKey: true, ...subjectAccessSelect(user.id) } },
            },
        });
        if (!item || !canWriteNotebook(resolveErrorItemRole(user.id, item))) {
            return notFound("Item not found");
        }
        if (!item.questionText?.trim()) {
            return badRequest("NO_QUESTION_TEXT");
        }

        const parsed = reanswerSchema.safeParse(await req.json().catch(() => ({})));
        const language = parsed.success && parsed.data.language === 'en' ? 'en' : 'zh';
        const scope = item.subject ? resolveNotebookScope(item.subject) : null;
        const subject = scope?.subject ? SUBJECT_DISPLAY_NAMES[scope.subject] : null;
        // 原图可能为 data URL 或外部 media: 引用；文字录入的题目没有原图
        const resolvedImage = await resolveImageToDataUrl(item.originalImageUrl);
        const image = resolvedImage?.startsWith('data:') ? resolvedImage : undefined;

        const questionText = item.questionText;

        // 按目标防重复：同一题目同一时刻只允许一个「重新解答」任务（reserve 失败返回 409，不扣额度、不调用 AI）
        const target = `error-item:${id}:reanswer`;
        const handle = reserveBackgroundTask({
            userId: user.id,
            kind: 'reanswer',
            subject: describeQuestion(item),
            link: `/error-items/${id}`,
            target,
        });
        if (!handle) {
            return taskAlreadyRunning(findRunningTask(user.id, target) ?? { id: '', kind: 'reanswer', startedAt: '', target });
        }

        const limited = await consumeAiQuota(user, 'reanswer');
        if (limited) {
            handle.cancel();
            return limited;
        }

        const customQuestionTypes = await getActiveCustomQuestionTypes(user.id);
        const knowledgePoints = item.tags?.map((tag) => tag.name) ?? [];

        if (wantsSseStream(req)) {
            return createSseResponse(req, async (emit) => {
                emit.status('generating');
                const result = await runReservedTask(handle, async () =>
                    trackReanswer(async () => (await getAIService({ userId: user.id, kind: 'reanswer' })).reanswerQuestion(
                        questionText,
                        language,
                        subject,
                        image,
                        item.gradeSemester,
                        undefined,
                        { questionType: item.questionType, knowledgePoints, customQuestionTypes, onDelta: emit.delta, signal: req.signal },
                    ))
                );
                if (!result.answerText.trim() && !result.analysis.trim()) {
                    emit.error('EMPTY_ANSWER');
                    return;
                }
                const updated = await prisma.errorItem.update({
                    where: { id },
                    data: { answerText: result.answerText, analysis: result.analysis },
                    select: { answerText: true, analysis: true },
                });
                logger.info({ errorItemId: id, hasImage: !!image, answerLength: updated.answerText?.length ?? 0, analysisLength: updated.analysis?.length ?? 0 }, 'Answer regenerated (SSE)');
                emit.result(updated);
            });
        }

        const result = await runReservedTask(handle, async () =>
            trackReanswer(async () => (await getAIService({ userId: user.id, kind: 'reanswer' })).reanswerQuestion(
                questionText,
                language,
                subject,
                image,
                item.gradeSemester,
                undefined,
                { questionType: item.questionType, knowledgePoints, customQuestionTypes },
            ))
        );
        if (!result.answerText.trim() && !result.analysis.trim()) {
            return badRequest("EMPTY_ANSWER");
        }

        const updated = await prisma.errorItem.update({
            where: { id },
            data: { answerText: result.answerText, analysis: result.analysis },
            select: { answerText: true, analysis: true },
        });
        logger.info({ errorItemId: id, hasImage: !!image, answerLength: updated.answerText?.length ?? 0, analysisLength: updated.analysis?.length ?? 0 }, 'Answer regenerated');
        return NextResponse.json(updated);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message }, 'Error regenerating answer');
        return internalError(message.startsWith('AI_') ? message.split(':')[0] : "Failed to regenerate answer");
    }
}

/** 耗时 AI 请求：浏览器中断连接后，前端可通过 /api/requests/:id 取回响应 */
export const POST = withRecoverableResponse(withUser(handlePost));
