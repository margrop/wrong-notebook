import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { notFound, badRequest, internalError, taskAlreadyRunning } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { describeQuestion, findRunningTask, reserveBackgroundTask, runReservedTask } from "@/lib/background-tasks";
import { serializeWrite } from "@/lib/db-write-queue";
import { consumeAiQuota } from "@/lib/ai-quota";
import { withRecoverableResponse } from "@/lib/recoverable-response";
import { canWriteNotebook, errorItemAccessSelect, resolveErrorItemRole } from "@/lib/notebook-access";

const logger = createLogger('api:error-items:analysis-figure');

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/error-items/:id/analysis-figure
 * 根据题目与解析让 AI 判断解析是否需要配图，并生成 SVG 解析配图后保存；
 * 解析不需要配图时清空已有解析配图。
 */
async function handlePost(
    _req: Request,
    { user, params }: RouteContext & AuthenticatedContext
) {
    const { id } = await params;

    try {
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: { ...errorItemAccessSelect(user.id), shortId: true, questionText: true, analysis: true, figureSvg: true },
        });
        if (!item || !canWriteNotebook(resolveErrorItemRole(user.id, item))) {
            return notFound("Item not found");
        }
        if (!item.analysis?.trim()) {
            return badRequest("NO_ANALYSIS");
        }

        // 按目标防重复：同一错题同一时刻只允许一个「生成解析配图」任务（reserve 失败返回 409，不扣额度、不调用 AI）
        const target = `error-item:${id}:analysis-figure`;
        const handle = reserveBackgroundTask({
            userId: user.id,
            kind: 'figure',
            subject: describeQuestion(item),
            link: `/error-items/${id}`,
            target,
        });
        if (!handle) {
            return taskAlreadyRunning(findRunningTask(user.id, target) ?? { id: '', kind: 'figure', startedAt: '', target });
        }

        const limited = await serializeWrite(() => consumeAiQuota(user, 'figure'));
        if (limited) {
            handle.cancel();
            return limited;
        }

        const updated = await runReservedTask(handle, async () => {
            const ai = await getAIService({ userId: user.id, kind: 'figure' });
            const figure = await ai.generateAnalysisFigure(item.questionText ?? '', item.analysis ?? '', item.figureSvg);
            return prisma.errorItem.update({
                where: { id },
                data: { analysisFigureSvg: figure.figureSvg },
                select: { analysisFigureSvg: true },
            });
        });

        logger.info({ errorItemId: id, svgLength: updated.analysisFigureSvg?.length ?? 0 }, 'Analysis figure generated');
        return NextResponse.json(updated);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message }, 'Error generating analysis figure');
        // AI 错误码交给前端映射为提示文案
        return internalError(message.startsWith('AI_') ? message.split(':')[0] : "Failed to generate analysis figure");
    }
}

/** 耗时 AI 请求：浏览器中断连接后，前端可通过 /api/requests/:id 取回响应 */
export const POST = withRecoverableResponse(withUser(handlePost));
