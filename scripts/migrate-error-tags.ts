/**
 * 错题知识点迁移脚本
 * 将现有 ErrorItem.knowledgePoints (JSON string) 迁移到 KnowledgeTag 关联
 * 
 * 使用: npx tsx scripts/migrate-error-tags.ts
 */

import { PrismaClient } from '@prisma/client';
import { inferTagScope, resolveOrCreateTags } from '../src/lib/tags/tag-resolver';

const prisma = new PrismaClient();

async function main() {
    console.log('🚀 开始迁移错题知识点数据...\n');

    // 获取所有有 knowledgePoints 的错题
    const errorItems = await prisma.errorItem.findMany({
        where: {
            knowledgePoints: { not: null }
        },
        select: {
            id: true,
            userId: true,
            knowledgePoints: true,
            subject: {
                select: { name: true, stage: true, subjectKey: true, tagSet: true }
            },
            gradeSemester: true,
        }
    });

    console.log(`📊 找到 ${errorItems.length} 条需要迁移的错题\n`);

    let migratedCount = 0;
    let linkedTagsCount = 0;

    for (const item of errorItems) {
        if (!item.knowledgePoints) continue;

        // 解析知识点 (可能是 JSON 数组或逗号分隔字符串)
        let tags: string[] = [];
        try {
            const parsed = JSON.parse(item.knowledgePoints);
            if (Array.isArray(parsed)) {
                tags = parsed.filter((t): t is string => typeof t === 'string');
            }
        } catch {
            // 尝试逗号分隔
            tags = item.knowledgePoints.split(',').map(t => t.trim()).filter(Boolean);
        }

        if (tags.length === 0) continue;

        // 按错题本自身的学科与标签体系解析标签：复用共享解析器，正确区分系统/自定义标签并按用户归属新建
        const { subjectKey, tagSet } = inferTagScope(item.subject);
        const tagConnections = await resolveOrCreateTags(prisma, {
            userId: item.userId,
            tagNames: tags,
            subjectKey,
            tagSet,
            gradeSemester: item.gradeSemester,
        });

        // 关联到错题（重复名称已由解析器去重）
        if (tagConnections.length > 0) {
            await prisma.errorItem.update({
                where: { id: item.id },
                data: { tags: { connect: tagConnections } }
            });
            linkedTagsCount += tagConnections.length;
        }

        migratedCount++;
        if (migratedCount % 50 === 0) {
            console.log(`  已处理 ${migratedCount}/${errorItems.length} 条...`);
        }
    }

    console.log(`\n✅ 迁移完成!`);
    console.log(`   - 处理错题数: ${migratedCount}`);
    console.log(`   - 创建关联数: ${linkedTagsCount}`);
}

main()
    .catch((e) => {
        console.error('❌ 迁移失败:', e);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
