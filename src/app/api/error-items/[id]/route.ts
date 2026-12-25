import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { cleanupOrphanMediaRefs, syncEntityMediaRefs } from "@/lib/media/lifecycle";
import type { Prisma } from "@prisma/client";
import { forbidden, notFound, badRequest, validationError, conflict, internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { resolveOrCreateTags, inferTagScope } from "@/lib/tags/tag-resolver";
import { normalizeMistakeStatusForSave } from "@/lib/question/mistake-status";
import { getDefaultPaperLevelGroupId } from "@/lib/paper-level";
import { isValidFigureAlign, isValidFigureScale, normalizeFigureSource } from "@/lib/figure-scale";
import { errorItemTagListSchema, updateErrorItemSchema } from "@/lib/schemas/error-items";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { questionTextFingerprint } from "@/lib/question/question-fingerprint";
import { serializeSubQuestions } from "@/lib/question/sub-questions";
import { canWriteNotebook, getErrorItemRole, getNotebookRole } from "@/lib/notebook-access";
import { isMediaRef } from "@/lib/media/refs";
import { toClientMediaUrl } from "@/lib/media/persist";

const logger = createLogger('api:error-items:id');

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const errorItem = await prisma.errorItem.findUnique({
            where: {
                id: id,
            },
            include: {
                subject: true,
                tags: true, // 包含标签关联
            },
        });

        if (!errorItem) {
            return notFound("Item not found");
        }

        // 所有者或共享成员可读；只读成员也可查看。附带角色供前端隐藏写操作入口
        const role = await getErrorItemRole(user.id, id);
        if (!role) {
            return forbidden("Not authorized to access this item");
        }

        const clientOriginalImageUrl = isMediaRef(errorItem.originalImageUrl)
            ? `/api/error-items/${errorItem.id}/image?v=${errorItem.updatedAt.getTime()}`
            : errorItem.originalImageUrl;

        return NextResponse.json({
            ...errorItem,
            originalImageUrl: clientOriginalImageUrl,
            figureImage: toClientMediaUrl(errorItem.figureImage),
            figureUploadImage: toClientMediaUrl(errorItem.figureUploadImage),
            role,
            canWrite: canWriteNotebook(role),
        });
    } catch (error) {
        logger.error({ error }, 'Error fetching item');
        return internalError("Failed to fetch error item");
    }
});

export const PUT = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const parsed = updateErrorItemSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid request body", parsed.error.issues);
        }
        const { knowledgePoints, gradeSemester, paperLevel, questionText, answerText, analysis, subjectId,  wrongAnswerText, mistakeAnalysis, mistakeStatus, geogebraCommands, difficultyStars, questionType, source, subQuestions, expectedUpdatedAt } = parsed.data;
        const { figureScale, figureAlign, figureSource, hasFigure, figureSvg, figureImage, figureUploadImage } = parsed.data;
        // 字符串形式的标签 JSON 先解析并按数组上限校验，避免非法 JSON 返回 500 或超大数组进入事务
        let tagNames: string[] | undefined;
        if (knowledgePoints !== undefined) {
            if (Array.isArray(knowledgePoints)) {
                tagNames = knowledgePoints;
            } else if (typeof knowledgePoints === 'string') {
                let parsedTags: unknown;
                try {
                    parsedTags = JSON.parse(knowledgePoints);
                } catch {
                    return badRequest("Invalid knowledgePoints JSON");
                }
                const tagList = errorItemTagListSchema.safeParse(parsedTags);
                if (!tagList.success) {
                    return validationError("Invalid knowledgePoints", tagList.error.issues);
                }
                tagNames = tagList.data;
            } else {
                tagNames = [];
            }
        }
        if (figureScale !== undefined && !isValidFigureScale(figureScale)) {
            return badRequest("figureScale must be an integer from 10 to 200");
        }
        if (figureAlign !== undefined && !isValidFigureAlign(figureAlign)) {
            return badRequest("figureAlign must be left, center, or right");
        }
        // 难度星级：1~5 的整数，null 表示清除
        if (difficultyStars !== undefined && difficultyStars !== null
            && !(Number.isInteger(difficultyStars) && difficultyStars >= 1 && difficultyStars <= 5)) {
            return badRequest("difficultyStars must be an integer from 1 to 5");
        }
        // 题型：null 或空串表示清除，无法识别时返回 400
        let normalizedQuestionType: string | null | undefined;
        if (questionType !== undefined) {
            if (questionType === null || questionType.trim() === '') {
                normalizedQuestionType = null;
            } else {
                const normalized = normalizeQuestionType(questionType);
                if (!normalized) {
                    return badRequest("Invalid questionType");
                }
                normalizedQuestionType = normalized;
            }
        }

        const errorItem = await prisma.errorItem.findUnique({
            where: { id },
            include: { subject: true },
        });

        if (!errorItem) {
            return notFound("Item not found");
        }

        if (!canWriteNotebook(await getErrorItemRole(user.id, id))) {
            return forbidden("Not authorized to update this item");
        }

        // 共享成员可能同时编辑同一题：客户端带上读取时的 updatedAt，过期则返回 409 由前端重新加载
        if (expectedUpdatedAt && errorItem.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()) {
            return conflict("ITEM_UPDATED_BY_OTHER");
        }

        // 构建更新数据
        const updateData: Prisma.ErrorItemUncheckedUpdateInput = {};
        if (figureScale !== undefined) updateData.figureScale = figureScale;
        if (figureAlign !== undefined) updateData.figureAlign = figureAlign;
        if (figureSource !== undefined) updateData.figureSource = figureSource;
        if (hasFigure !== undefined) updateData.hasFigure = hasFigure;
        if (figureSvg === null) updateData.figureSvg = null;
        if (figureImage === null) updateData.figureImage = null;
        if (figureUploadImage === null) updateData.figureUploadImage = null;
        if (figureSvg === null || figureImage === null || figureUploadImage === null) {
            const nextFigureSvg = figureSvg === null ? null : errorItem.figureSvg;
            const nextFigureImage = figureImage === null ? null : errorItem.figureImage;
            const nextFigureUploadImage = figureUploadImage === null ? null : errorItem.figureUploadImage;
            if (hasFigure === undefined && !nextFigureSvg && !nextFigureImage && !nextFigureUploadImage) {
                updateData.hasFigure = false;
            }
            if (figureSource === undefined) {
                updateData.figureSource = normalizeFigureSource(errorItem.figureSource, {
                    svg: nextFigureSvg,
                    image: nextFigureImage,
                    upload: nextFigureUploadImage,
                });
            }
        }
        if (gradeSemester !== undefined) updateData.gradeSemester = gradeSemester;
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
            updateData.paperLevel = paperLevel;
        } else if (!errorItem.paperLevel) {
            const defaultPaperLevel = await getDefaultPaperLevelGroupId(user.id, difficultyStars);
            if (defaultPaperLevel) updateData.paperLevel = defaultPaperLevel;
        }
        if (questionText !== undefined) {
            updateData.questionText = questionText;
            // 题干变化后同步刷新判重指纹，避免按旧哈希误判
            const fingerprint = questionTextFingerprint(questionText, errorItem.ocrText);
            updateData.normalizedHash = fingerprint?.normalizedHash ?? null;
            updateData.normalizedLength = fingerprint?.normalizedLength ?? null;
        }
        if (answerText !== undefined) updateData.answerText = answerText;
        if (analysis !== undefined) updateData.analysis = analysis;
        if (wrongAnswerText !== undefined) updateData.wrongAnswerText = wrongAnswerText || null;
        if (mistakeAnalysis !== undefined) updateData.mistakeAnalysis = mistakeAnalysis || null;
        if (subjectId !== undefined) {
            // 目标错题本须存在且当前账号可写（所有者或 edit 成员）
            if (!canWriteNotebook(await getNotebookRole(user.id, subjectId))) {
                return forbidden("Not authorized to move to this notebook");
            }
            updateData.subjectId = subjectId === "" ? null : subjectId;
        }
        if (mistakeStatus !== undefined || wrongAnswerText !== undefined || mistakeAnalysis !== undefined) {
            const nextWrongAnswerText = wrongAnswerText !== undefined ? wrongAnswerText : errorItem.wrongAnswerText;
            // 只改错因分析或错误解答时沿用原作答状态
            updateData.mistakeStatus = normalizeMistakeStatusForSave(
                mistakeStatus !== undefined ? mistakeStatus : errorItem.mistakeStatus,
                nextWrongAnswerText
            );
        }
        if (geogebraCommands !== undefined) updateData.geogebraCommands = geogebraCommands || null;
        if (difficultyStars !== undefined) updateData.difficultyStars = difficultyStars;
        if (normalizedQuestionType !== undefined) updateData.questionType = normalizedQuestionType;
        if (source !== undefined) updateData.source = source?.trim() || null;
        // 人工修正小问边界与内容；null/空数组恢复为整题展示
        if (subQuestions !== undefined) updateData.subQuestions = serializeSubQuestions(subQuestions);

        logger.info({ id }, 'Updating error item');

        // 将「解析标签 + 更新错题记录（含标签 set/connect）」放入同一事务，保证中途失败不会留下新建的孤立标签或半更新状态
        const expectedDate = expectedUpdatedAt ? new Date(expectedUpdatedAt) : null;
        const updated = await runSerializedTransaction(async (tx) => {
            // 乐观锁必须在写事务内复核：事务外校验与写入之间的并发提交会静默覆盖先写入的字段
            if (expectedDate) {
                const current = await tx.errorItem.findUnique({
                    where: { id },
                    select: { updatedAt: true },
                });
                if (!current || current.updatedAt.getTime() !== expectedDate.getTime()) return null;
            }

            // 处理 knowledgePoints (标签)
            if (tagNames !== undefined) {
                // 推断学科和标签体系
                const { subjectKey, tagSet } = inferTagScope(errorItem.subject);

                // gradeSemester 上下文取法保持原逻辑：请求中提供的优先，否则用错题已有的
                const contextGrade = gradeSemester !== undefined ? gradeSemester : errorItem.gradeSemester;

                const tagConnections = await resolveOrCreateTags(tx, {
                    userId: user.id,
                    tagNames,
                    subjectKey,
                    tagSet,
                    gradeSemester: contextGrade,
                });

                // 更新标签关联: 先断开所有，再连接新的
                updateData.tags = {
                    set: [], // 先清空
                    connect: tagConnections,
                };

            }

            const result = await tx.errorItem.update({
                where: { id },
                data: updateData,
                include: { tags: true },
            });
            if (subjectId !== undefined || figureImage === null || figureUploadImage === null) {
                await syncEntityMediaRefs(
                    {
                        entity: "error_item",
                        entityId: result.id,
                        userId: result.userId,
                        subjectId: result.subjectId,
                        mediaRefs: [result.originalImageUrl, result.figureImage, result.figureUploadImage],
                    },
                    tx,
                );
            }
            return result;
        });

        if (!updated) return conflict("ITEM_UPDATED_BY_OTHER");
        if (figureImage === null || figureUploadImage === null) {
            await cleanupOrphanMediaRefs([
                figureImage === null ? errorItem.figureImage : null,
                figureUploadImage === null ? errorItem.figureUploadImage : null,
            ]);
        }
        return NextResponse.json(updated);
    } catch (error) {
        logger.error({ error }, 'Error updating item');
        return internalError("Failed to update error item");
    }
});
