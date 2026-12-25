import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, notFound, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { MAX_UPLOADED_FIGURE_LENGTH, sanitizeUploadedFigureImage } from "@/lib/figure-image";
import { normalizeFigureSource } from "@/lib/figure-scale";
import { canWriteNotebook, errorItemAccessSelect, resolveErrorItemRole } from "@/lib/notebook-access";
import { persistImageValue, toClientMediaUrl } from "@/lib/media/persist";
import { cleanupOrphanMediaRefs, syncEntityMediaRefs } from "@/lib/media/lifecycle";

const logger = createLogger('api:error-items:figure-image');

type RouteContext = { params: Promise<{ id: string }> };

const bodySchema = z.object({
    imageDataUrl: z.string().max(MAX_UPLOADED_FIGURE_LENGTH),
});

/**
 * PUT /api/error-items/:id/figure-image
 * 保存用户手动上传的清晰配图（PNG/JPEG/WebP），保留原配图，并把显示来源切到上传配图。
 */
export const PUT = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const parsed = bodySchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return badRequest("INVALID_IMAGE");
        }

        const image = sanitizeUploadedFigureImage(parsed.data.imageDataUrl);
        if (!image) {
            return badRequest("INVALID_IMAGE");
        }

        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: {
                ...errorItemAccessSelect(user.id),
                originalImageUrl: true,
                figureImage: true,
                figureUploadImage: true,
            },
        });
        if (!item || !canWriteNotebook(resolveErrorItemRole(user.id, item))) {
            return notFound("Item not found");
        }

        const persistedImage = await persistImageValue(image);
        const updated = await prisma.errorItem.update({
            where: { id },
            data: { figureUploadImage: persistedImage, figureSource: 'upload', hasFigure: true },
            select: { figureUploadImage: true, figureSource: true },
        });
        await syncEntityMediaRefs({
            entity: "error_item",
            entityId: id,
            userId: item.userId,
            subjectId: item.subjectId,
            mediaRefs: [item.originalImageUrl, item.figureImage, persistedImage],
        });
        if (item.figureUploadImage && item.figureUploadImage !== persistedImage) {
            await cleanupOrphanMediaRefs([item.figureUploadImage]);
        }

        logger.info({ errorItemId: id, imageLength: persistedImage.length }, 'Uploaded figure saved');
        return NextResponse.json({
            ...updated,
            figureUploadImage: toClientMediaUrl(updated.figureUploadImage),
        });
    } catch (error) {
        logger.error({ error }, 'Error saving uploaded figure');
        return internalError("Failed to save uploaded figure");
    }
});

/**
 * DELETE /api/error-items/:id/figure-image
 * 删除用户手动上传的配图；若仍有 AI 重绘或裁剪原配图则自动回退到可用来源，否则复位为无配图状态。
 */
export const DELETE = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: {
                ...errorItemAccessSelect(user.id),
                originalImageUrl: true,
                figureSvg: true,
                figureImage: true,
                figureUploadImage: true,
                figureSource: true,
            },
        });
        if (!item || !canWriteNotebook(resolveErrorItemRole(user.id, item))) {
            return notFound("Item not found");
        }

        const nextSource = normalizeFigureSource(
            item.figureSource === 'upload' ? 'svg' : item.figureSource,
            { svg: item.figureSvg, image: item.figureImage, upload: null },
        );
        const nextHasFigure = Boolean(item.figureSvg || item.figureImage);
        const updated = await prisma.errorItem.update({
            where: { id },
            data: {
                figureUploadImage: null,
                figureSource: nextSource,
                hasFigure: nextHasFigure,
            },
            select: {
                hasFigure: true,
                figureUploadImage: true,
                figureSource: true,
                updatedAt: true,
            },
        });

        await syncEntityMediaRefs({
            entity: "error_item",
            entityId: id,
            userId: item.userId,
            subjectId: item.subjectId,
            mediaRefs: [item.originalImageUrl, item.figureImage],
        });
        if (item.figureUploadImage) {
            await cleanupOrphanMediaRefs([item.figureUploadImage]);
        }
        logger.info({ errorItemId: id, nextSource, nextHasFigure }, 'Uploaded figure removed');
        return NextResponse.json(updated);
    } catch (error) {
        logger.error({ error }, 'Error removing uploaded figure');
        return internalError("Failed to remove uploaded figure");
    }
});
