import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { badRequest, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { batchDeleteSchema } from "@/lib/schemas/error-items";
import { buildBatchResults } from "@/lib/error-list/batch-operation";
import { getNotebookAccessSets, writableErrorItemWhere } from "@/lib/notebook-access";
import { isAdmin } from "@/lib/auth-utils";
import { deleteEntityMediaRefs } from "@/lib/media/lifecycle";

const logger = createLogger('api:error-items:batch-delete');

/**
 * POST /api/error-items/batch-delete
 * 批量删除错题
 * Body: { ids: string[] }
 */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    logger.info('POST /api/error-items/batch-delete called');

    try {
        const parsed = batchDeleteSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return badRequest("ids must be a non-empty array of at most 100 strings");
        }
        const { ids } = parsed.data;

        logger.debug({ userId: user.id, idsCount: ids.length }, 'Batch delete request');

        // 删除仅所有者或管理员：edit 共享成员可编辑，但不能删除共享错题
        const admin = isAdmin(user);
        const access = admin ? null : await getNotebookAccessSets(user.id);
        const itemsToDelete = await prisma.errorItem.findMany({
            where: admin
                ? { id: { in: ids } }
                : { id: { in: ids }, ...writableErrorItemWhere(user.id, access!.ownedIds) },
            select: { id: true },
        });
        const ownedIds = itemsToDelete.map(item => item.id);

        const unauthorizedIds = ids.filter(id => !ownedIds.includes(id));

        if (unauthorizedIds.length > 0) {
            logger.warn({ unauthorizedIds }, 'Some items do not belong to user or do not exist');
        }

        // 执行删除
        let deletedCount = 0;
        if (ownedIds.length > 0) {
            const result = await prisma.errorItem.deleteMany({
                where: {
                    id: { in: ownedIds },
                },
            });
            deletedCount = result.count;
            await deleteEntityMediaRefs("error_item", ownedIds);
        }

        logger.info({ deletedCount, requestedCount: ids.length, failedCount: unauthorizedIds.length }, 'Batch delete completed');

        return NextResponse.json({
            deleted: deletedCount,
            failed: unauthorizedIds,
            results: buildBatchResults(ids, new Set(ownedIds)),
        });
    } catch (error) {
        logger.error({ error }, 'Error in batch delete');
        return internalError("Failed to delete items");
    }
});
