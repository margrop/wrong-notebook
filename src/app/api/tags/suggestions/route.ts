import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import { internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { isGradeInStage, isNotebookStage } from "@/lib/notebook-scope";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

const logger = createLogger('api:tags:suggestions');

/**
 * GET /api/tags/suggestions
 * 获取标签建议（支持搜索）
 * Query params:
 *   - q: 搜索词
 *   - subject: 学科 (可选, e.g., 'math')
 *   - stage: 学段 (可选)
 *   - tagSet: 标签体系 (可选, 默认 'default')
 *
 * 从数据库 KnowledgeTag 表查询，包含当前标签体系下的系统标签和用户的自定义标签
 */
export const GET = withUser(async (req, { user }) => {
    try {
        const { searchParams } = new URL(req.url);
        const query = searchParams.get("q")?.toLowerCase() || "";
        const subject = searchParams.get("subject") || undefined;
        const stage = searchParams.get("stage") || undefined;
        const tagSet = searchParams.get("tagSet")?.trim() || "default";

        const whereCondition: Prisma.KnowledgeTagWhereInput = {
            tagSet,
            ...(subject ? { subject } : {}),
            OR: [
                { isSystem: true },
                { userId: user.id },
            ],
        };

        const allTags = await prisma.knowledgeTag.findMany({
            where: whereCondition,
            select: {
                id: true,
                name: true,
                parentId: true,
                userId: true,
                isSystem: true,
                children: { select: { id: true } },
            },
        });

        const tagMap = new Map<string, typeof allTags[0]>();
        allTags.forEach(t => tagMap.set(t.id, t));

        let suggestions = allTags.filter(t => t.children.length === 0);

        // 按学段过滤（复用 notebook-scope.ts 的统一年级正则，支持小学/初中/高中/大学）
        if (stage && isNotebookStage(stage)) {
            suggestions = suggestions.filter(tag => {
                // 用户自定义标签不受系统学段树限制
                if (!tag.isSystem) {
                    return true;
                }

                let current = tag;
                while (current.parentId && tagMap.get(current.parentId)) {
                    current = tagMap.get(current.parentId)!;
                }
                return isGradeInStage(current.name, stage);
            });
        }

        if (query) {
            suggestions = suggestions.filter((tag) =>
                tag.name.toLowerCase().includes(query)
            );
        }

        const finalSuggestions = suggestions
            .slice(0, 30)
            .map(s => s.name);

        return NextResponse.json({
            suggestions: finalSuggestions,
            total: suggestions.length,
        });
    } catch (error) {
        logger.error({ error }, 'Error getting tag suggestions');
        return internalError("Failed to get tag suggestions");
    }
});
