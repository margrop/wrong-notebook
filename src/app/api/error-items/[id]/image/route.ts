import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { notFound, badRequest, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { canWriteNotebook, errorItemAccessSelect, resolveErrorItemRole } from "@/lib/notebook-access";

const logger = createLogger('api:error-items:image');

/** 与新建错题时的上限一致 */
const MAX_IMAGE_LENGTH = 20 * 1024 * 1024;

const bodySchema = z.object({
    imageDataUrl: z.string()
        .max(MAX_IMAGE_LENGTH)
        .regex(/^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/),
});

/** 允许直接输出的原图类型；不输出 SVG 等可执行脚本的格式 */
const SERVABLE_IMAGE = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([\s\S]+)$/;

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/error-items/:id/image
 * 以二进制图片输出原题图片（或 ?kind=figure 时按配图来源输出裁剪/上传配图，缺省回退原图），
 * 供列表与顺序复习按需懒加载，避免列表接口携带大段 base64。
 * 链接带 `?v=<更新时间>`，换图后链接随之变化，因此可长期缓存。
 */
export const GET = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const kind = new URL(req.url).searchParams.get("kind");

    try {
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: {
                ...errorItemAccessSelect(user.id),
                originalImageUrl: true,
                ...(kind === "figure" ? { figureImage: true, figureUploadImage: true, figureSource: true } : {}),
            },
        });
        if (!item || !resolveErrorItemRole(user.id, item)) {
            return notFound("Item not found");
        }

        let targetUrl = item.originalImageUrl;
        if (kind === "figure") {
            const figureItem = item as typeof item & {
                figureImage?: string | null;
                figureUploadImage?: string | null;
                figureSource?: string | null;
            };
            if (figureItem.figureSource === "upload" && figureItem.figureUploadImage) {
                targetUrl = figureItem.figureUploadImage;
            } else if (figureItem.figureSource === "image" && figureItem.figureImage) {
                targetUrl = figureItem.figureImage;
            } else {
                targetUrl = figureItem.figureUploadImage || figureItem.figureImage || item.originalImageUrl;
            }
        }

        const match = targetUrl.match(SERVABLE_IMAGE);
        if (!match) {
            return notFound("Image not found");
        }

        const body = Buffer.from(match[2], "base64");
        return new Response(new Uint8Array(body), {
            headers: {
                "Content-Type": match[1],
                "Content-Length": String(body.length),
                "Cache-Control": "private, max-age=31536000, immutable",
                "X-Content-Type-Options": "nosniff",
            },
        });
    } catch (error) {
        logger.error({ error }, 'Error reading original image');
        return internalError("Failed to read image");
    }
});

/**
 * PUT /api/error-items/:id/image
 * 替换（或补充）原题图片；题目文字、配图等其他内容不变
 */
export const PUT = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const parsed = bodySchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return badRequest("INVALID_IMAGE");
        }

        const item = await prisma.errorItem.findUnique({ where: { id }, select: errorItemAccessSelect(user.id) });
        if (!item || !canWriteNotebook(resolveErrorItemRole(user.id, item))) {
            return notFound("Item not found");
        }

        await prisma.errorItem.update({ where: { id }, data: { originalImageUrl: parsed.data.imageDataUrl } });
        logger.info({ errorItemId: id, imageLength: parsed.data.imageDataUrl.length }, 'Original image replaced');
        return NextResponse.json({ originalImageUrl: parsed.data.imageDataUrl });
    } catch (error) {
        logger.error({ error }, 'Error replacing original image');
        return internalError("Failed to replace image");
    }
});
