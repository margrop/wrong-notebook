import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { forbidden, notFound, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { errorItemAccessSelect, resolveErrorItemRole } from "@/lib/notebook-access";
import { isAdmin } from "@/lib/auth-utils";
import { cleanupOrphanMediaRefs, deleteEntityMediaRefs } from "@/lib/media/lifecycle";

const logger = createLogger('api:error-items:delete');

type RouteContext = { params: Promise<{ id: string }> };

export const DELETE = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        // Verify ownership before deletion
        const errorItem = await prisma.errorItem.findUnique({
            where: { id: id },
            select: {
                ...errorItemAccessSelect(user.id),
                originalImageUrl: true,
                figureImage: true,
                figureUploadImage: true,
            },
        });

        if (!errorItem) {
            return notFound("Item not found");
        }

        // 删除仅所有者或管理员：edit 共享成员可编辑，但不能删除共享错题
        if (!isAdmin(user) && resolveErrorItemRole(user.id, errorItem) !== "owner") {
            return forbidden("Only the owner or an administrator can delete this item");
        }

        // Delete the item
        await prisma.errorItem.delete({
            where: { id: id },
        });
        await deleteEntityMediaRefs("error_item", [id]);

        await cleanupOrphanMediaRefs([
            errorItem.originalImageUrl,
            errorItem.figureImage,
            errorItem.figureUploadImage,
        ]);

        return NextResponse.json({ message: "Deleted successfully" });
    } catch (error) {
        logger.error({ error }, 'Error deleting item');
        return internalError("Failed to delete error item");
    }
});
