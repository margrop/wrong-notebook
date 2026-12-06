import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { badRequest, internalError, notFound } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { accessibleErrorItemWhere, getNotebookAccessSets } from "@/lib/notebook-access";
import { getMediaStorage, isMediaRef } from "@/lib/media/storage";

const logger = createLogger("api:media:resolve");

/**
 * 校验当前用户是否有权访问持有指定 `media:<key>` 引用的任意实体。
 */
async function canAccessMediaRef(userId: string, ref: string): Promise<boolean> {
    const access = await getNotebookAccessSets(userId);
    const errorItem = await prisma.errorItem.findFirst({
        where: {
            AND: [
                accessibleErrorItemWhere(userId, access.readIds),
                {
                    OR: [
                        { originalImageUrl: ref },
                        { figureImage: ref },
                        { figureUploadImage: ref },
                    ],
                },
            ],
        },
        select: { id: true },
    });
    if (errorItem) return true;

    const examQuestion = await prisma.examQuestion.findFirst({
        where: {
            paper: { userId },
            OR: [{ figureImage: ref }, { figureUploadImage: ref }],
        },
        select: { id: true },
    });
    if (examQuestion) return true;

    const answerSheet = await prisma.examAnswerSheet.findFirst({
        where: { userId, image: ref },
        select: { id: true },
    });
    if (answerSheet) return true;

    const answerCrop = await prisma.examAnswerCrop.findFirst({
        where: { image: ref, sheet: { userId } },
        select: { id: true },
    });
    if (answerCrop) return true;

    const practiceRecord = await prisma.practiceRecord.findFirst({
        where: { userId, originalImageUrl: ref },
        select: { id: true },
    });
    return Boolean(practiceRecord);
}

/**
 * GET /api/media/resolve?ref=media:<sha256>.<ext>
 * 统一鉴权媒体分发接口：校验当前用户对目标媒体引用的访问权限后，
 * 优先 302 重定向到对象存储私有签名 URL，回退为流式二进制响应。
 */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    const ref = new URL(req.url).searchParams.get("ref")?.trim() ?? "";
    if (!isMediaRef(ref)) {
        return badRequest("INVALID_MEDIA_REF");
    }

    try {
        const allowed = await canAccessMediaRef(user.id, ref);
        if (!allowed) {
            return notFound("Media not found");
        }

        const storage = getMediaStorage();
        const signedUrl = await storage.getSignedReadUrl(ref);
        if (signedUrl) {
            return new Response(null, {
                status: 302,
                headers: {
                    Location: signedUrl,
                    "Cache-Control": "private, max-age=300",
                },
            });
        }

        const loaded = await storage.get(ref);
        if (!loaded) {
            return notFound("Media not found");
        }

        return new NextResponse(new Uint8Array(loaded.buffer), {
            headers: {
                "Content-Type": loaded.mimeType,
                "Content-Length": String(loaded.buffer.byteLength),
                "Cache-Control": "private, max-age=31536000, immutable",
                "X-Content-Type-Options": "nosniff",
            },
        });
    } catch (error) {
        logger.error({ error }, "Error resolving media ref");
        return internalError("Failed to resolve media");
    }
});
