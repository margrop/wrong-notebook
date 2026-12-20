import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import type { Prisma } from "@prisma/client";
import { badRequest, internalError, validationError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { batchUpdateSchema } from "@/lib/schemas/error-items";
import { buildBatchResults } from "@/lib/error-list/batch-operation";
import { inferTagScope, resolveOrCreateTags } from "@/lib/tags/tag-resolver";
import { manualMasteryUpdateData } from "@/lib/mastery-status";
import { getNotebookAccessSets, writableErrorItemWhere } from "@/lib/notebook-access";

const logger = createLogger('api:error-items:batch-update');

/**
 * POST /api/error-items/batch-update
 * 批量修改错题来源与年级学期；只更新请求中出现的字段，未出现的字段保持原值。
 * Body: { ids: string[], source?: string | null, gradeSemester?: string | null }
 */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = batchUpdateSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("ids must be a non-empty array of at most 100 strings, and at least one updatable field is required", parsed.error.issues);
        }
        const { ids, source, gradeSemester, paperLevel, knowledgePoints, masteryStatus } = parsed.data;

        // 标签按每道题所属错题本的学科与体系写入，因此同时读取标签上下文
        const access = await getNotebookAccessSets(user.id);
        const writableWhere = writableErrorItemWhere(user.id, access.writeIds);
        const owned = await prisma.errorItem.findMany({
            where: { id: { in: ids }, ...writableWhere },
            select: {
                id: true,
                gradeSemester: true,
                subject: { select: { name: true, tagSet: true, subjectKey: true, stage: true } },
            },
        });
        const ownedIds = new Set(owned.map((item) => item.id));

        const data: Prisma.ErrorItemUncheckedUpdateInput = {};
        if (source !== undefined) data.source = source?.trim() || null;
        if (gradeSemester !== undefined) data.gradeSemester = gradeSemester?.trim() || null;
        if (paperLevel !== undefined) {
            if (paperLevel !== null) {
                const group = await prisma.paperGroup.findFirst({
                    where: { id: paperLevel, userId: user.id, isActive: true },
                    select: { id: true },
                });
                if (!group) {
                    return badRequest("Invalid paperLevel");
                }
            }
            data.paperLevel = paperLevel;
        }
        if (masteryStatus !== undefined) {
            Object.assign(data, manualMasteryUpdateData(masteryStatus));
        }

        let updated = 0;
        const okIds = new Set<string>();

        if (knowledgePoints === undefined) {
            // 只改来源/年级：单条 updateMany 在一个事务内完成本批全部更新
            if (ownedIds.size > 0) {
                updated = (await prisma.errorItem.updateMany({
                    where: { id: { in: [...ownedIds] }, ...writableWhere },
                    data,
                })).count;
                for (const id of ownedIds) okIds.add(id);
            }
        } else {
            // 改标签：逐题事务写入来源/年级与标签关联，单题失败不影响其他题。
            // 同标签体系、同年级的标签解析结果复用，避免重复查找/创建。
            const tagNames = knowledgePoints ?? [];
            const tagCache = new Map<string, { id: string }[]>();
            for (const item of owned) {
                try {
                    const { subjectKey, tagSet } = inferTagScope(item.subject);
                    const contextGrade = gradeSemester !== undefined ? gradeSemester : item.gradeSemester;
                    const cacheKey = `${subjectKey}|${tagSet}|${contextGrade ?? ''}`;
                    let tagConnections = tagCache.get(cacheKey);
                    if (!tagConnections) {
                        tagConnections = await resolveOrCreateTags(prisma, {
                            userId: user.id,
                            tagNames,
                            subjectKey,
                            tagSet,
                            gradeSemester: contextGrade,
                        });
                        tagCache.set(cacheKey, tagConnections);
                    }
                    await runSerializedTransaction(async (tx) => {
                        await tx.errorItem.update({
                            where: { id: item.id },
                            data: {
                                ...data,
                                tags: { set: [], connect: tagConnections },
                            },
                        });
                    });
                    updated += 1;
                    okIds.add(item.id);
                } catch (error) {
                    logger.warn({ userId: user.id, errorItemId: item.id, error }, 'Batch tag update failed for item');
                }
            }
        }

        const failed = ids.filter((id) => !okIds.has(id));
        logger.info({
            userId: user.id,
            updated,
            failedCount: failed.length,
            fields: Object.keys(data),
            tagsUpdated: knowledgePoints !== undefined,
        }, 'Batch update completed');
        return NextResponse.json({
            updated,
            failed,
            results: buildBatchResults(ids, okIds),
        });
    } catch (error) {
        logger.error({ error }, 'Error in batch update');
        return internalError("Failed to update items");
    }
});
