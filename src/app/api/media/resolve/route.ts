import { NextResponse } from "next/server";
import { badRequest, internalError, notFound } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { canAccessMediaRefIndexed } from "@/lib/media/lifecycle";
import { getMediaStorage, isMediaRef } from "@/lib/media/storage";

const logger = createLogger("api:media:resolve");

/**
 * GET /api/media/resolve?ref=media:<sha256>.<ext>
 * 统一鉴权媒体分发接口：优先走 MediaRefIndex 索引鉴权（替代 5 表全表扫描），
 * 校验通过后优先 302 重定向到对象存储私有签名 URL，回退为流式二进制响应。
 */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    const ref = new URL(req.url).searchParams.get("ref")?.trim() ?? "";
    if (!isMediaRef(ref)) {
        return badRequest("INVALID_MEDIA_REF");
    }

    try {
        const allowed = await canAccessMediaRefIndexed(user.id, ref);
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
