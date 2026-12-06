import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, notFound, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { MAX_UPLOADED_FIGURE_LENGTH, sanitizeUploadedFigureImage } from "@/lib/figure-image";
import { canWriteNotebook, errorItemAccessSelect, resolveErrorItemRole } from "@/lib/notebook-access";
import { persistImageValue, toClientMediaUrl } from "@/lib/media/persist";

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

        const item = await prisma.errorItem.findUnique({ where: { id }, select: errorItemAccessSelect(user.id) });
        if (!item || !canWriteNotebook(resolveErrorItemRole(user.id, item))) {
            return notFound("Item not found");
        }

        const persistedImage = await persistImageValue(image);
        const updated = await prisma.errorItem.update({
            where: { id },
            data: { figureUploadImage: persistedImage, figureSource: 'upload', hasFigure: true },
            select: { figureUploadImage: true, figureSource: true },
        });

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
