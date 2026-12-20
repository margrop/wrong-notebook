import "server-only";

import { z } from "zod";
import type { Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { MAX_PAPER_LEVEL_LENGTH } from "@/lib/constants/paper-level";
import type { QuestionTypeFilterValue, TimeFilter } from "@/lib/error-list/error-list-filters";
import { buildErrorListWhere, parseErrorListQueryParams } from "@/lib/error-list/error-list-query";
import type { ErrorListQueryParams } from "@/lib/error-list/error-list-query";
import { ERROR_ITEM_LIST_SELECT } from "@/lib/error-list/error-list-select";
import { getErrorMessage } from "@/lib/error-message";
import {
    accessibleErrorItemOwnerOrShareWhere,
    canWriteNotebook,
    getNotebookAccessSets,
    getNotebookRole,
    resolveErrorItemRole,
    subjectAccessSelect,
    writableErrorItemWhere,
} from "@/lib/notebook-access";
import { PRACTICE_RECORD_COUNT, masteryStatusOf } from "@/lib/mastery-status";
import type { MasteryStatus } from "@/lib/mastery-status";
import { normalizeMistakeStatusForSave } from "@/lib/question/mistake-status";
import { importSchema, saveQuestion } from "@/lib/question/question-save";
import type { SaveQuestionResult } from "@/lib/question/question-save";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { batchDeleteSchema, batchMoveSchema } from "@/lib/schemas/error-items";
import { inferTagScope, resolveOrCreateTags } from "@/lib/tags/tag-resolver";
import { McpToolError } from "./shared";

export interface ListQuestionsInput {
    notebookId?: string;
    query?: string;
    tag?: string;
    chapter?: string;
    mastery?: MasteryStatus;
    timeRange?: TimeFilter;
    gradeSemester?: string;
    paperLevel?: string;
    questionTypes?: QuestionTypeFilterValue[];
    page?: number;
    pageSize?: number;
}

export async function listQuestions(user: User, input: ListQuestionsInput) {
    const params = new URLSearchParams();
    if (input.notebookId) params.set("subjectId", input.notebookId);
    if (input.query) params.set("query", input.query);
    if (input.tag) params.set("tag", input.tag);
    if (input.chapter) params.set("chapter", input.chapter);
    if (input.mastery) params.set("mastery", input.mastery);
    if (input.timeRange) params.set("timeRange", input.timeRange);
    if (input.gradeSemester) params.set("gradeSemester", input.gradeSemester);
    if (input.paperLevel) params.set("paperLevel", input.paperLevel);
    if (input.questionTypes?.length) params.set("questionTypes", input.questionTypes.join(","));
    if (input.page !== undefined) params.set("page", String(input.page));
    if (input.pageSize !== undefined) params.set("pageSize", String(input.pageSize));

    const query: ErrorListQueryParams = parseErrorListQueryParams(params);
    const { readIds } = await getNotebookAccessSets(user.id);
    const where = await buildErrorListWhere(query, user.id, user.masteryThreshold, prisma, readIds);

    const select = {
        ...ERROR_ITEM_LIST_SELECT,
        subject: { select: { id: true, name: true } },
    } satisfies Prisma.ErrorItemSelect;

    const [total, items] = await Promise.all([
        prisma.errorItem.count({ where }),
        prisma.errorItem.findMany({
            where,
            orderBy: { createdAt: "desc" },
            skip: (query.page - 1) * query.pageSize,
            take: query.pageSize,
            select,
        }),
    ]);

    return {
        items: items.map(({ _count, ...item }) => ({
            ...item,
            masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, user.masteryThreshold, item.masterySource, item.masteryLevel),
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.ceil(total / query.pageSize),
    };
}

export interface GetQuestionInput {
    id: string;
    includeImage?: boolean;
}

export async function getQuestion(userId: string, masteryThreshold: number, input: GetQuestionInput) {
    const select = {
        id: true,
        shortId: true,
        questionText: true,
        answerText: true,
        analysis: true,
        wrongAnswerText: true,
        mistakeAnalysis: true,
        mistakeStatus: true,
        knowledgePoints: true,
        questionType: true,
        source: true,
        gradeSemester: true,
        difficultyStars: true,
        masteryLevel: true,
        masteryProbability: true,
        masterySource: true,
        masteryReason: true,
        createdAt: true,
        updatedAt: true,
        userId: true,
        subjectId: true,
        subject: { select: { id: true, name: true, ...subjectAccessSelect(userId) } },
        tags: { select: { id: true, name: true } },
        _count: PRACTICE_RECORD_COUNT,
        ...(input.includeImage ? { originalImageUrl: true } : {}),
    } satisfies Prisma.ErrorItemSelect;

    const item = await prisma.errorItem.findFirst({
        where: {
            AND: [
                { OR: [{ id: input.id }, { shortId: input.id }] },
                accessibleErrorItemOwnerOrShareWhere(userId),
            ],
        },
        select,
    });
    if (!item || !resolveErrorItemRole(userId, item)) {
        throw new McpToolError(`Question "${input.id}" not found`);
    }
    const { _count, userId: _ownerId, subjectId: _subjectId, subject, ...rest } = item;
    return {
        ...rest,
        subject: subject ? { id: subject.id, name: subject.name } : null,
        practiceRecordCount: _count.practiceRecords,
        masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, masteryThreshold, item.masterySource, item.masteryLevel),
    };
}

export interface AddQuestionInput {
    notebookId?: string;
    subjectName?: string;
    questionText?: string | null;
    answerText?: string | null;
    analysis?: string | null;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    mistakeStatus?: string | null;
    knowledgePoints?: string[];
    gradeSemester?: string | null;
    recognizedGradeSemester?: string | null;
    paperLevel?: string | null;
    difficultyStars?: number | null;
    questionType?: string | null;
    source?: string | null;
    originalImageUrl?: string;
    geogebraCommands?: string | null;
    hasFigure?: boolean;
    figureSvg?: string | null;
    figureImage?: string | null;
    figureSource?: string;
}

export async function addQuestion(user: User, input: AddQuestionInput): Promise<SaveQuestionResult> {
    if (input.notebookId) {
        const role = await getNotebookRole(user.id, input.notebookId);
        if (!canWriteNotebook(role)) {
            throw new McpToolError(`Notebook "${input.notebookId}" not found or not writable for this user`);
        }
    }

    const body = {
        ...input,
        subjectId: input.notebookId ?? undefined,
        subjectName: input.subjectName ?? undefined,
    };
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const path = issue?.path.join(".");
        throw new McpToolError(`Invalid question input${path ? ` at ${path}` : ""}: ${issue?.message ?? "unknown error"}`);
    }
    return saveQuestion(user, parsed.data, { origin: "mcp" });
}

export type BatchAddQuestionItem = Omit<AddQuestionInput, "notebookId" | "subjectName">;

const batchAddQuestionSchema = importSchema.omit({ subjectId: true, subjectName: true });

export const addQuestionsBatchSchema = z.object({
    notebookId: z.string().optional(),
    subjectName: z.string().max(100).optional(),
    questions: z.array(batchAddQuestionSchema).min(1).max(100),
});

export type AddQuestionsBatchInput = z.input<typeof addQuestionsBatchSchema>;

export interface BatchAddQuestionResult {
    total: number;
    created: number;
    duplicate: number;
    failed: number;
    results: Array<{
        index: number;
        status: "created" | "duplicate" | "failed";
        questionId?: string;
        shortId?: string;
        error?: { code: string; details?: unknown };
    }>;
}

/**
 * 一次写入多道题：逐条复用 add_question 的校验、判重与标签规则，单条失败不影响其他条目。
 * 数组上限 100，与批量修改/删除接口一致；返回逐条状态便于 Agent 追踪失败原因。
 */
export async function addQuestionsBatch(user: User, input: AddQuestionsBatchInput): Promise<BatchAddQuestionResult> {
    const parsed = addQuestionsBatchSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? "Invalid batch question input");
    }
    const { notebookId, subjectName, questions } = parsed.data;
    const results: BatchAddQuestionResult["results"] = [];
    let created = 0;
    let duplicate = 0;
    let failed = 0;

    for (const [index, question] of questions.entries()) {
        try {
            const result = await addQuestion(user, { ...question, notebookId, subjectName });
            if (result.ok) {
                results.push({
                    index,
                    status: result.status,
                    questionId: result.item.id,
                    shortId: result.item.shortId ?? undefined,
                });
                if (result.status === "created") created += 1;
                else duplicate += 1;
            } else {
                failed += 1;
                results.push({ index, status: "failed", error: { code: result.error.code, details: result.error.details } });
            }
        } catch (error) {
            failed += 1;
            results.push({ index, status: "failed", error: { code: "MCP_TOOL_ERROR", details: getErrorMessage(error) } });
        }
    }

    return { total: questions.length, created, duplicate, failed, results };
}

export const batchUpdateQuestionsSchema = z.object({
    ids: z.array(z.string().min(1)).min(1).max(100),
    source: z.string().trim().max(200).nullable().optional(),
    gradeSemester: z.string().trim().max(200).nullable().optional(),
    paperLevel: z.string().max(MAX_PAPER_LEVEL_LENGTH).nullable().optional(),
    knowledgePoints: z.array(z.string().trim().min(1).max(200)).max(100).nullable().optional(),
    questionType: z.string().max(200).nullable().optional(),
    difficultyStars: z.number().int().min(1).max(5).nullable().optional(),
    mistakeStatus: z.string().max(30).nullable().optional(),
    masteryLevel: z.number().int().min(0).max(2).optional(),
}).refine(
    (value) => Object.entries(value).some(([key, field]) => key !== "ids" && field !== undefined),
    { message: "At least one update field is required" },
);

export type BatchUpdateQuestionsInput = z.input<typeof batchUpdateQuestionsSchema>;

export interface BatchUpdateQuestionsResult {
    total: number;
    updated: number;
    failed: number;
    results: Array<{
        id: string;
        status: "updated" | "failed";
        questionId?: string;
        shortId?: string;
        tags?: string[];
        error?: string;
    }>;
}

/**
 * 一次修改多道题的来源、年级、卷别、知识点、题型、难度或掌握状态；逐题独立事务，单条失败不影响其他条目。
 * ids 同时接受 CUID 与 6 位短 ID；知识点先清空再连接解析后的标签，与单题修改一致。
 */
export async function updateQuestionsBatch(user: User, input: BatchUpdateQuestionsInput): Promise<BatchUpdateQuestionsResult> {
    const parsed = batchUpdateQuestionsSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? "Invalid batch update input");
    }
    const { ids, source, gradeSemester, paperLevel, knowledgePoints, questionType, difficultyStars, mistakeStatus, masteryLevel } = parsed.data;

    if (paperLevel !== undefined && paperLevel !== null) {
        const group = await prisma.paperGroup.findFirst({
            where: { id: paperLevel, userId: user.id, isActive: true },
            select: { id: true },
        });
        if (!group) throw new McpToolError(`Paper level "${paperLevel}" not found`);
    }

    let normalizedQuestionType: string | null | undefined;
    if (questionType !== undefined) {
        if (questionType === null || questionType.trim() === "") normalizedQuestionType = null;
        else {
            normalizedQuestionType = normalizeQuestionType(questionType);
            if (!normalizedQuestionType) throw new McpToolError(`Invalid questionType "${questionType}"`);
        }
    }

    const { writeIds } = await getNotebookAccessSets(user.id);
    const results: BatchUpdateQuestionsResult["results"] = [];
    let updated = 0;
    let failed = 0;

    for (const id of ids) {
        const item = await prisma.errorItem.findFirst({
            where: {
                AND: [
                    { OR: [{ id }, { shortId: id }] },
                    writableErrorItemWhere(user.id, writeIds),
                ],
            },
            select: {
                id: true,
                shortId: true,
                wrongAnswerText: true,
                gradeSemester: true,
                subject: { select: { name: true, stage: true, subjectKey: true, tagSet: true } },
            },
        });
        if (!item) {
            failed += 1;
            results.push({ id, status: "failed", error: "Question not found or not writable for this user" });
            continue;
        }

        try {
            const data: Prisma.ErrorItemUncheckedUpdateInput = {};
            if (source !== undefined) data.source = source?.trim() || null;
            if (gradeSemester !== undefined) data.gradeSemester = gradeSemester;
            if (paperLevel !== undefined) data.paperLevel = paperLevel;
            if (difficultyStars !== undefined) data.difficultyStars = difficultyStars;
            if (normalizedQuestionType !== undefined) data.questionType = normalizedQuestionType;
            if (masteryLevel !== undefined) data.masteryLevel = masteryLevel;
            if (mistakeStatus !== undefined) {
                data.mistakeStatus = normalizeMistakeStatusForSave(mistakeStatus, item.wrongAnswerText);
            }

            const updatedItem = await runSerializedTransaction(async (tx) => {
                if (knowledgePoints !== undefined) {
                    const tagNames = knowledgePoints ?? [];
                    const { subjectKey, tagSet } = inferTagScope(item.subject);
                    const tagConnections = await resolveOrCreateTags(tx, {
                        userId: user.id,
                        tagNames,
                        subjectKey,
                        tagSet,
                        gradeSemester: gradeSemester !== undefined ? gradeSemester : item.gradeSemester,
                    });
                    data.tags = { set: [], connect: tagConnections };
                }
                return tx.errorItem.update({
                    where: { id: item.id },
                    data,
                    select: { id: true, shortId: true, tags: { select: { name: true } } },
                });
            });

            updated += 1;
            results.push({
                id,
                status: "updated",
                questionId: updatedItem.id,
                shortId: updatedItem.shortId ?? undefined,
                tags: updatedItem.tags.map((tag) => tag.name),
            });
        } catch (error) {
            failed += 1;
            results.push({ id, status: "failed", error: getErrorMessage(error) });
        }
    }

    return { total: ids.length, updated, failed, results };
}

/** 把输入 id（CUID 或短 ID）映射到当前用户可写的错题；返回映射、可写错题本集合与失败列表 */
async function resolveWritableErrorItems(userId: string, ids: string[]): Promise<{
    writableIds: string[];
    writeIds: string[];
    failed: string[];
}> {
    const { writeIds } = await getNotebookAccessSets(userId);
    const found = await prisma.errorItem.findMany({
        where: {
            AND: [
                { OR: [{ id: { in: ids } }, { shortId: { in: ids } }] },
                writableErrorItemWhere(userId, writeIds),
            ],
        },
        select: { id: true, shortId: true },
    });
    const byInput = new Map<string, string>();
    for (const item of found) {
        byInput.set(item.id, item.id);
        if (item.shortId) byInput.set(item.shortId, item.id);
    }
    const writableIds = [...new Set(ids.map((id) => byInput.get(id)).filter((id): id is string => !!id))];
    const failed = ids.filter((id) => !byInput.has(id));
    return { writableIds, writeIds, failed };
}

export type BatchDeleteQuestionsInput = z.input<typeof batchDeleteSchema>;

/** 一次删除多道错题；返回实际删除数与未找到/不可写的 id */
export async function deleteQuestionsBatch(user: User, input: BatchDeleteQuestionsInput) {
    const parsed = batchDeleteSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? "Invalid batch delete input");
    }
    const { writableIds, writeIds, failed } = await resolveWritableErrorItems(user.id, parsed.data.ids);
    const deleted = writableIds.length > 0
        ? (await prisma.errorItem.deleteMany({
            where: {
                AND: [
                    { id: { in: writableIds } },
                    writableErrorItemWhere(user.id, writeIds),
                ],
            },
        })).count
        : 0;
    return { deleted, failed };
}

export type BatchMoveQuestionsInput = z.input<typeof batchMoveSchema>;

/** 一次把多道错题移动到指定错题本；知识点标签保持不变 */
export async function moveQuestionsBatch(user: User, input: BatchMoveQuestionsInput) {
    const parsed = batchMoveSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? "Invalid batch move input");
    }
    const { ids, subjectId } = parsed.data;
    const targetRole = await getNotebookRole(user.id, subjectId);
    if (!canWriteNotebook(targetRole)) {
        throw new McpToolError(`Notebook "${subjectId}" not found or not writable for this user`);
    }
    const { writableIds, writeIds, failed } = await resolveWritableErrorItems(user.id, ids);
    const moved = writableIds.length > 0
        ? (await prisma.errorItem.updateMany({
            where: {
                AND: [
                    { id: { in: writableIds } },
                    writableErrorItemWhere(user.id, writeIds),
                ],
            },
            data: { subjectId },
        })).count
        : 0;
    return { moved, failed };
}
