import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { badRequest, forbidden, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { batchMoveSchema } from "@/lib/schemas/error-items";
import { buildBatchResults } from "@/lib/error-list/batch-operation";
import { canWriteNotebook, getNotebookAccessSets, getNotebookRole, writableErrorItemWhere } from "@/lib/notebook-access";
import { updateErrorItemsMediaRefSubject } from "@/lib/media/lifecycle";

const logger = createLogger('api:error-items:batch-move');

/**
 * POST /api/error-items/batch-move
 * 批量把错题移动到另一个错题本；知识点标签保持不变。
 * Body: { ids: string[], subjectId: string }
 */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = batchMoveSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return badRequest("ids must be a non-empty array of at most 100 strings and subjectId is required");
        }
        const { ids, subjectId } = parsed.data;

        // 目标错题本须可写（所有者或 edit 成员），与单题修改的权限规则一致
        if (!canWriteNotebook(await getNotebookRole(user.id, subjectId))) {
            return forbidden("Not authorized to move to this notebook");
        }

        const access = await getNotebookAccessSets(user.id);
        const owned = await prisma.errorItem.findMany({
            where: { id: { in: ids }, ...writableErrorItemWhere(user.id, access.writeIds) },
            select: { id: true },
        });
        const ownedIds = owned.map((item) => item.id);
        const failed = ids.filter((id) => !ownedIds.includes(id));

        let movedCount = 0;
        if (ownedIds.length > 0) {
            const result = await prisma.errorItem.updateMany({
                where: { id: { in: ownedIds }, ...writableErrorItemWhere(user.id, access.writeIds) },
                data: { subjectId },
            });
            movedCount = result.count;
            await updateErrorItemsMediaRefSubject(ownedIds, subjectId);
        }

        logger.info({ userId: user.id, subjectId, movedCount, failedCount: failed.length }, 'Batch move completed');
        return NextResponse.json({
            moved: movedCount,
            failed,
            results: buildBatchResults(ids, new Set(ownedIds)),
        });
    } catch (error) {
        logger.error({ error }, 'Error in batch move');
        return internalError("Failed to move items");
    }
});
