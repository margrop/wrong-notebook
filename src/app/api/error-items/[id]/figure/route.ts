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
import { z } from "zod";

const logger = createLogger('api:error-items:figure');

type RouteContext = { params: Promise<{ id: string }> };
/** 可选的配图裁剪结果（data URL）；未提供时使用整张原图 */
const figureCropSchema = z.object({
    imageBase64: z.string().max(15 * 1024 * 1024).regex(/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/).optional(),
}).strip();

/**
 * POST /api/error-items/:id/figure
 * 用原题图片让 AI 重新判断是否有配图，并重绘 SVG 配图后保存
 */
async function handlePost(
    req: Request,
    { user, params }: RouteContext & AuthenticatedContext
) {
    const { id } = await params;

    try {
        const parsedBody = figureCropSchema.safeParse(await req.json().catch(() => ({})));
        if (!parsedBody.success) return badRequest("INVALID_IMAGE");
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: { ...errorItemAccessSelect(user.id), shortId: true, originalImageUrl: true, questionText: true },
        });
        if (!item || !canWriteNotebook(resolveErrorItemRole(user.id, item))) {
            return notFound("Item not found");
        }

        // 原图以 data URL 保存；文字录入的题目没有原图，无法重绘
        const match = item.originalImageUrl?.match(/^data:([^;]+);base64,([\s\S]+)$/);
        const cropped = parsedBody.data.imageBase64?.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/);
        if (!cropped && !match) {
            return badRequest("NO_ORIGINAL_IMAGE");
        }
        const imageBase64 = cropped?.[2] ?? match![2];
        const mimeType = cropped?.[1] ?? match![1];

        // 按目标防重复：同一错题同一时刻只允许一个「重绘配图」任务（reserve 失败返回 409，不扣额度、不调用 AI）
        const target = `error-item:${id}:figure`;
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
            const figure = await ai.generateFigureSvg(imageBase64, mimeType, item.questionText);
            return prisma.errorItem.update({
                where: { id },
                data: { hasFigure: figure.hasFigure, figureSvg: figure.figureSvg, ...(figure.figureImage ? { figureImage: figure.figureImage } : {}) },
                select: { hasFigure: true, figureSvg: true, figureImage: true },
            });
        });

        logger.info({ errorItemId: id, hasFigure: updated.hasFigure, svgLength: updated.figureSvg?.length ?? 0 }, 'Figure regenerated');
        return NextResponse.json(updated);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message }, 'Error regenerating figure');
        // AI 错误码交给前端映射为提示文案
        return internalError(message.startsWith('AI_') ? message.split(':')[0] : "Failed to regenerate figure");
    }
}

/** 耗时 AI 请求：浏览器中断连接后，前端可通过 /api/requests/:id 取回响应 */
export const POST = withRecoverableResponse(withUser(handlePost));
