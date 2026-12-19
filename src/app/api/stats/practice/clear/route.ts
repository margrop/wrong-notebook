import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { scheduleMasteryEvaluation } from "@/lib/mastery";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { invalidateReviewScheduleForItems } from "@/lib/review-due";

const logger = createLogger('api:stats:practice:clear');

/**
 * 清空练习历史：删除当前用户的练习记录，并在同一事务内重置已无剩余记录的错题掌握度。
 * 共享错题仍有其他成员的练习记录时，事务提交后重新评估，避免掌握度停留在旧值。
 */
export const DELETE = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    const userId = user.id;

    try {
        // 先取受影响的错题 ID；删除后无法再从记录反查
        const affected = await prisma.practiceRecord.findMany({
            where: { userId, errorItemId: { not: null } },
            select: { errorItemId: true },
            distinct: ['errorItemId'],
        });
        const itemIds = affected.flatMap(({ errorItemId }) => errorItemId ? [errorItemId] : []);

        const result = await runSerializedTransaction(async (tx) => {
            const deleted = await tx.practiceRecord.deleteMany({
                where: { userId },
            });

            await invalidateReviewScheduleForItems(itemIds, tx);
            if (itemIds.length === 0) {
                return { count: deleted.count, resetIds: [] as string[], reevaluateIds: [] as string[] };
            }

            // 事务内复查剩余记录：无任何记录的重置为「待复习」，仍有记录的交给后台重新评估
            const remaining = await tx.practiceRecord.groupBy({
                by: ['errorItemId'],
                where: { errorItemId: { in: itemIds } },
                _count: { id: true },
            });
            const remainingIds = new Set(remaining.flatMap(({ errorItemId }) => errorItemId ? [errorItemId] : []));
            const resetIds = itemIds.filter((id) => !remainingIds.has(id));
            const reevaluateIds = itemIds.filter((id) => remainingIds.has(id));

            if (resetIds.length > 0) {
                await tx.errorItem.updateMany({
                    where: {
                        id: { in: resetIds },
                        OR: [{ masterySource: null }, { masterySource: { not: 'manual' } }],
                    },
                    data: {
                        masteryLevel: 0,
                        masteryProbability: null,
                        masteryReason: null,
                        masterySource: null,
                        masteryEvaluatedAt: null,
                    },
                });
            }

            return { count: deleted.count, resetIds, reevaluateIds };
        });

        if (result.reevaluateIds.length > 0) scheduleMasteryEvaluation(result.reevaluateIds);

        return NextResponse.json({
            message: "Practice history cleared successfully",
            count: result.count,
            masteryResetCount: result.resetIds.length,
        });
    } catch (error) {
        logger.error({ error }, 'Error clearing practice stats');
        return internalError("Failed to clear stats");
    }
});
