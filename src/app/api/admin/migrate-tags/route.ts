import { NextResponse } from "next/server";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { internalError } from "@/lib/api-errors";
import { withAdmin } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import {
    MATH_CURRICULUM, MATH_GRADE_ORDER,
    PHYSICS_CURRICULUM, PHYSICS_GRADE_ORDER,
    ENGLISH_CURRICULUM, ENGLISH_GRADE_ORDER,
    CHEMISTRY_CURRICULUM, CHEMISTRY_GRADE_ORDER,
    BIOLOGY_CURRICULUM, BIOLOGY_GRADE_ORDER,
    CHINESE_CURRICULUM, CHINESE_GRADE_ORDER,
    HISTORY_CURRICULUM, HISTORY_GRADE_ORDER,
    GEOGRAPHY_CURRICULUM, GEOGRAPHY_GRADE_ORDER,
    POLITICS_CURRICULUM, POLITICS_GRADE_ORDER
} from "@/lib/tags/data";
import { seedMath, seedStandardSubject } from "@/lib/tags/seed";
import { seedUniversityGrades } from "@/lib/tags/seed/university-grades";
import { createLogger } from "@/lib/logger";
import { findParentTagIdForGrade } from "@/lib/tags/tag-recognition";

const logger = createLogger('api:admin:migrate-tags');

// 定义关联备份类型
interface TagAssociation {
    errorItemId: string;
    tagName: string;
    subject: string;
    tagSet: string;
}

export const POST = withAdmin(async (_req: Request, { session }: AuthenticatedContext) => {
    try {
        logger.info({ email: session.user.email }, 'Tag migration initiated');
        let totalCreated = 0;
        let associationsRestored = 0;
        let customTagsCreated = 0;

        await runSerializedTransaction(async (tx) => {
            // ========== STEP 1: 备份现有关联关系 ==========
            logger.info('Step 1: Backing up tag associations...');
            const associations: TagAssociation[] = [];

            // 查询所有带有系统标签的错题
            const errorItemsWithSystemTags = await tx.errorItem.findMany({
                select: {
                    id: true,
                    tags: {
                        where: { isSystem: true },
                        select: { name: true, subject: true, tagSet: true }
                    }
                }
            });

            // 构建关联备份
            for (const item of errorItemsWithSystemTags) {
                for (const tag of item.tags) {
                    associations.push({
                        errorItemId: item.id,
                        tagName: tag.name,
                        subject: tag.subject,
                        tagSet: tag.tagSet,
                    });
                }
            }
            logger.info({ associationCount: associations.length, itemCount: errorItemsWithSystemTags.length }, 'Backup complete');

            // ========== STEP 2: 删除旧标签并重建 ==========
            logger.info('Step 2: Rebuilding system tags...');

            // Math
            await tx.knowledgeTag.deleteMany({ where: { isSystem: true, subject: 'math', tagSet: 'default' } });
            totalCreated += await seedMath(tx, MATH_CURRICULUM, MATH_GRADE_ORDER);

            // Physics
            await tx.knowledgeTag.deleteMany({ where: { isSystem: true, subject: 'physics', tagSet: 'default' } });
            totalCreated += await seedStandardSubject(tx, 'physics', PHYSICS_CURRICULUM, PHYSICS_GRADE_ORDER);

            // English
            await tx.knowledgeTag.deleteMany({ where: { isSystem: true, subject: 'english', tagSet: 'default' } });
            totalCreated += await seedStandardSubject(tx, 'english', ENGLISH_CURRICULUM, ENGLISH_GRADE_ORDER);

            // Chemistry
            await tx.knowledgeTag.deleteMany({ where: { isSystem: true, subject: 'chemistry', tagSet: 'default' } });
            totalCreated += await seedStandardSubject(tx, 'chemistry', CHEMISTRY_CURRICULUM, CHEMISTRY_GRADE_ORDER);

            // Biology
            await tx.knowledgeTag.deleteMany({ where: { isSystem: true, subject: 'biology', tagSet: 'default' } });
            totalCreated += await seedStandardSubject(tx, 'biology', BIOLOGY_CURRICULUM, BIOLOGY_GRADE_ORDER);

            // Chinese
            await tx.knowledgeTag.deleteMany({ where: { isSystem: true, subject: 'chinese', tagSet: 'default' } });
            totalCreated += await seedStandardSubject(tx, 'chinese', CHINESE_CURRICULUM, CHINESE_GRADE_ORDER);

            // History
            await tx.knowledgeTag.deleteMany({ where: { isSystem: true, subject: 'history', tagSet: 'default' } });
            totalCreated += await seedStandardSubject(tx, 'history', HISTORY_CURRICULUM, HISTORY_GRADE_ORDER);

            // Geography
            await tx.knowledgeTag.deleteMany({ where: { isSystem: true, subject: 'geography', tagSet: 'default' } });
            totalCreated += await seedStandardSubject(tx, 'geography', GEOGRAPHY_CURRICULUM, GEOGRAPHY_GRADE_ORDER);

            // Politics
            await tx.knowledgeTag.deleteMany({ where: { isSystem: true, subject: 'politics', tagSet: 'default' } });
            totalCreated += await seedStandardSubject(tx, 'politics', POLITICS_CURRICULUM, POLITICS_GRADE_ORDER);

            // 大学：只有年级根节点，知识点由 AI 在错题本内生成
            totalCreated += await seedUniversityGrades(tx);

            logger.info({ totalCreated }, 'Tags created');

            // ========== STEP 3: 恢复关联关系 ==========
            logger.info('Step 3: Restoring associations...');

            // 按 errorItemId 分组
            const associationsByItem = new Map<string, TagAssociation[]>();
            for (const assoc of associations) {
                const list = associationsByItem.get(assoc.errorItemId) || [];
                list.push(assoc);
                associationsByItem.set(assoc.errorItemId, list);
            }

            // 为每个错题恢复关联
            for (const [errorItemId, itemAssociations] of associationsByItem) {
                const newTagIds: string[] = [];

                for (const assoc of itemAssociations) {
                    // 按名称+学科查找新标签
                    const newTag = await tx.knowledgeTag.findFirst({
                        where: {
                            name: assoc.tagName,
                            subject: assoc.subject,
                            isSystem: true,
                            tagSet: assoc.tagSet,
                        },
                        select: { id: true }
                    });

                    if (newTag) {
                        newTagIds.push(newTag.id);
                        associationsRestored++;
                    } else {
                        // 系统标签未找到，创建为自定义标签（绑定到执行迁移的管理员）
                        logger.warn({ tagName: assoc.tagName, subject: assoc.subject }, 'Tag not found, creating as custom tag');

                        // 查找执行操作的用户
                        const adminUser = await tx.user.findUnique({
                            where: session.user.id
                                ? { id: session.user.id }
                                : { email: session.user!.email! },
                            select: { id: true }
                        });

                        if (adminUser) {
                            // 检查是否已存在同名自定义标签
                            let customTag = await tx.knowledgeTag.findFirst({
                                where: {
                                    name: assoc.tagName,
                                    subject: assoc.subject,
                                    userId: adminUser.id,
                                    tagSet: assoc.tagSet,
                                },
                                select: { id: true }
                            });

                            if (!customTag) {
                                // Try to find grade context - this is tricky here as we only have tagName.
                                // But we know errorItemId is associated with this tag.
                                // We can fetch the error item to get the grade.
                                // However, we are inside a loop over associations.
                                // Let's simplify: If we are creating custom tags here, it's a fallback.
                                // Can we get grade from assoc? We need to update TagAssociation interface Step 1.
                                // For now, let's leave as is or fetch item?
                                // Fetching item per tag creation is ok (rare case).
                                const errorItem = await tx.errorItem.findUnique({
                                    where: { id: errorItemId },
                                    select: { gradeSemester: true }
                                });

                                // 必须用事务内新建的年级节点；全局 prisma 读到的是事务前即将删除的旧标签
                                const parentId = await findParentTagIdForGrade(errorItem?.gradeSemester, assoc.subject, tx, assoc.tagSet);

                                customTag = await tx.knowledgeTag.create({
                                    data: {
                                        name: assoc.tagName,
                                        subject: assoc.subject,
                                        isSystem: false,
                                        userId: adminUser.id,
                                        parentId: parentId || null,
                                        tagSet: assoc.tagSet,
                                    },
                                    select: { id: true }
                                });
                                customTagsCreated++;
                            }

                            newTagIds.push(customTag.id);
                            associationsRestored++;
                        }
                    }
                }

                if (newTagIds.length > 0) {
                    // 更新错题的标签关联（使用 connect 而非 set，保留自定义标签）
                    await tx.errorItem.update({
                        where: { id: errorItemId },
                        data: {
                            tags: {
                                connect: newTagIds.map(id => ({ id }))
                            }
                        }
                    });
                }
            }

            logger.info({ associationsRestored, customTagsCreated }, 'Associations restored');
        }, {
            timeout: 120000 // 增加超时时间以处理关联恢复
        });

        logger.info({ totalCreated, associationsRestored, customTagsCreated }, 'Tag migration completed');
        return NextResponse.json({
            success: true,
            count: totalCreated,
            associationsRestored,
            customTagsCreated,
            message: "Tag migration complete with associations preserved"
        });

    } catch (error) {
        logger.error({ error }, 'Tag migration error');
        return internalError("Failed to migrate tags");
    }
});
