import { NextResponse } from "next/server";
import { z } from "zod";
import { forbidden, internalError, notFound, validationError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { setManualMastered } from "@/lib/mastery";
import { canWriteNotebook, getErrorItemRole } from "@/lib/notebook-access";
import { prisma } from "@/lib/prisma";

const logger = createLogger('api:error-items:mastery');

type RouteContext = { params: Promise<{ id: string }> };

const toggleMasteredSchema = z.object({
    mastered: z.boolean(),
}).strict();

/**
 * PATCH /api/error-items/:id/mastery
 * 手动一键「标熟 / 取消标熟」：保留原题与练习记录，仅切换手动掌握标记。
 */
export const PATCH = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const parsed = toggleMasteredSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("mastered boolean is required", parsed.error.issues);
        }

        const exists = await prisma.errorItem.findUnique({ where: { id }, select: { id: true } });
        if (!exists) {
            return notFound("Item not found");
        }

        const role = await getErrorItemRole(user.id, id);
        if (!canWriteNotebook(role)) {
            return forbidden("Not authorized to update this item");
        }

        const result = await setManualMastered(id, parsed.data.mastered);
        if (!result) {
            return notFound("Item not found");
        }

        return NextResponse.json(result);
    } catch (error) {
        logger.error({ error, errorItemId: id }, 'Failed to toggle manual mastered status');
        return internalError("Failed to update mastery status");
    }
});
