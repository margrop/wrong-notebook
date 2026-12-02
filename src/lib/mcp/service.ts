import "server-only";

import { z } from "zod";
import type { KnowledgeTag, Prisma, User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import type { ParsedQuestion } from "@/lib/ai";
import { consumeAiQuota } from "@/lib/ai-quota";
import { describeQuestion, findRunningTask, reserveBackgroundTask, runReservedTask } from "@/lib/background-tasks";
import { runSerializedTransaction, serializeWrite } from "@/lib/db-write-queue";
import { MAX_FIGURE_SVG_LENGTH, sanitizeFigureSvg } from "@/lib/figure-svg";
import { parseLastPractice, serializeLastPractice } from "@/lib/last-practice";
import type { LastPractice } from "@/lib/last-practice";
import { createLogger } from "@/lib/logger";
import { PRACTICE_RESULTS, scheduleMasteryEvaluation } from "@/lib/mastery";
import { masteryLevelOf } from "@/lib/mastery-status";
import { generatePracticeSchema } from "@/lib/schemas/practice";
import { selectBankQuestion } from "@/lib/question-bank/selection";
import { createNotebookSchema } from "@/lib/schemas/notebooks";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/constants/pagination";
import { ERROR_ITEM_LIST_SELECT } from "@/lib/error-list/error-list-select";
import { buildErrorListWhere, parseErrorListQueryParams } from "@/lib/error-list/error-list-query";
import type { ErrorListQueryParams } from "@/lib/error-list/error-list-query";
import { PRACTICE_RECORD_COUNT, masteryStatusOf } from "@/lib/mastery-status";
import type { MasteryStatus } from "@/lib/mastery-status";
import { getMasteryThreshold } from "@/lib/mastery";
import { getAppTimeZone } from "@/lib/config";
import { getDayRange } from "@/lib/date-time";
import { getReviewPlan, isReviewDue } from "@/lib/review-schedule";
import type { ReviewRecord } from "@/lib/review-schedule";
import { parseStatsRange, getRangeStart } from "@/lib/stats/stats-range";
import type { StatsRange } from "@/lib/stats/stats-range";
import { resolveStatsSubjectId } from "@/lib/stats/stats-filter";
import { masteryStatusWhere } from "@/lib/mastery-status";
import { formatDateTime } from "@/lib/date-time";
import {
    createExamPaperFromSources,
    generateExamPaper,
    isPaperGenerating,
    recordExamResults,
} from "@/lib/exam/exam";
import type { ExamLastResult, ExamMode, ExamPickRule, ExamScope } from "@/lib/exam/exam";
import { splitParallelSources } from "@/lib/exam/exam-parallel";
import { parseQuestionIdEntries } from "@/lib/exam/exam-question-ids";
import { DEFAULT_EXAM_SOURCE, getExamSourceProvider } from "@/lib/exam/exam-sources";
import { buildWeakTags, type WeakTagSourceItem } from "@/lib/tags/weak-tags";
import { importSchema, saveQuestion } from "@/lib/question/question-save";
import type { SaveQuestionResult } from "@/lib/question/question-save";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { normalizeMistakeStatusForSave } from "@/lib/question/mistake-status";
import { inferTagScope, resolveOrCreateTags } from "@/lib/tags/tag-resolver";
import { createImportTask, createTextImportTask, getImportTask, retryImportTask } from "@/lib/import/import-tasks";
import { MAX_PAPER_LEVEL_LENGTH } from "@/lib/constants/paper-level";
import { batchDeleteSchema, batchMoveSchema } from "@/lib/schemas/error-items";
import { getErrorMessage } from "@/lib/error-message";
import { randomUUID } from "node:crypto";
import type { QuestionTypeFilterValue, TimeFilter } from "@/lib/error-list/error-list-filters";
import type { NotebookStage, NotebookSubject } from "@/lib/notebook-scope";

/** 工具调用失败：消息直接返回给 MCP 客户端 */
export class McpToolError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "McpToolError";
    }
}

/** 从统一错误响应中提取可返回给 MCP 客户端的错误文本 */
function describeResponseError(body: unknown): string | null {
    if (!body || typeof body !== "object" || !("error" in body)) return null;
    const error = body.error;
    if (!error || typeof error !== "object") return null;
    const code = "code" in error && typeof error.code === "string" ? error.code : null;
    const message = "message" in error && typeof error.message === "string" ? error.message : null;
    if (!code && !message) return null;
    return code ? `${code}: ${message ?? "request failed"}` : message;
}

/** 读取 NextResponse 的 JSON；非 2xx 时转换为工具错误 */
async function readJsonResponse(response: { ok: boolean; status: number; json(): Promise<unknown> }): Promise<unknown> {
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
        throw new McpToolError(describeResponseError(body) ?? `Import task request failed (${response.status})`);
    }
    return body;
}

export interface NotebookSummary {
    id: string;
    name: string;
    stage: string;
    subjectKey: string | null;
    tagSet: string;
    questionCount: number;
    createdAt: Date;
}

export async function listNotebooks(userId: string): Promise<NotebookSummary[]> {
    const notebooks = await prisma.subject.findMany({
        where: { userId },
        include: { _count: { select: { errorItems: true } } },
        orderBy: { createdAt: "desc" },
    });
    return notebooks.map(({ _count, ...notebook }) => ({
        ...notebook,
        questionCount: _count.errorItems,
    }));
}

export interface CreateNotebookInput {
    name: string;
    stage: NotebookStage;
    subjectKey: NotebookSubject;
    tagSet?: string;
}

export async function createNotebook(user: User, input: CreateNotebookInput): Promise<NotebookSummary> {
    const parsed = createNotebookSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? "Invalid notebook name, stage or subject");
    }
    const { name, stage, subjectKey } = parsed.data;
    const tagSet = parsed.data.tagSet?.trim() || "default";

    const existing = await prisma.subject.findUnique({
        where: { name_userId: { name: name.trim(), userId: user.id } },
    });
    if (existing) {
        throw new McpToolError(`Notebook "${name.trim()}" already exists`);
    }

    const notebook = await prisma.subject.create({
        data: { name: name.trim(), stage, subjectKey, tagSet, userId: user.id },
        include: { _count: { select: { errorItems: true } } },
    });
    const { _count, ...created } = notebook;
    return { ...created, questionCount: _count.errorItems };
}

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
    const where = await buildErrorListWhere(query, user.id, user.masteryThreshold, prisma);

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
            masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, user.masteryThreshold),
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
        masteryProbability: true,
        masteryReason: true,
        createdAt: true,
        updatedAt: true,
        subject: { select: { id: true, name: true } },
        tags: { select: { id: true, name: true } },
        _count: PRACTICE_RECORD_COUNT,
        ...(input.includeImage ? { originalImageUrl: true } : {}),
    } satisfies Prisma.ErrorItemSelect;

    const item = await prisma.errorItem.findFirst({
        where: { userId, OR: [{ id: input.id }, { shortId: input.id }] },
        select,
    });
    if (!item) {
        throw new McpToolError(`Question "${input.id}" not found`);
    }
    const { _count, ...rest } = item;
    return {
        ...rest,
        practiceRecordCount: _count.practiceRecords,
        masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, masteryThreshold),
    };
}

export interface AddQuestionInput {
    notebookId?: string;
    subjectName?: string;
    questionText?: string;
    answerText?: string;
    analysis?: string;
    wrongAnswerText?: string;
    mistakeAnalysis?: string;
    mistakeStatus?: string;
    knowledgePoints?: string[];
    gradeSemester?: string;
    recognizedGradeSemester?: string;
    paperLevel?: string;
    difficultyStars?: number;
    questionType?: string;
    source?: string;
    originalImageUrl?: string;
    geogebraCommands?: string;
    hasFigure?: boolean;
    figureSvg?: string;
    figureImage?: string;
    figureSource?: string;
}

export async function addQuestion(user: User, input: AddQuestionInput): Promise<SaveQuestionResult> {
    if (input.notebookId) {
        const notebook = await prisma.subject.findFirst({
            where: { id: input.notebookId, userId: user.id },
            select: { id: true },
        });
        if (!notebook) {
            throw new McpToolError(`Notebook "${input.notebookId}" not found for this user`);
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

    const results: BatchUpdateQuestionsResult["results"] = [];
    let updated = 0;
    let failed = 0;

    for (const id of ids) {
        const item = await prisma.errorItem.findFirst({
            where: { userId: user.id, OR: [{ id }, { shortId: id }] },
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
            results.push({ id, status: "failed", error: "Question not found for this user" });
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

            const updatedItem = await prisma.$transaction(async (tx) => {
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

/** 把输入 id（CUID 或短 ID）映射到当前用户的错题；返回归属映射与失败列表 */
async function resolveOwnedErrorItems(userId: string, ids: string[]): Promise<{ ownedIds: string[]; failed: string[] }> {
    const found = await prisma.errorItem.findMany({
        where: { userId, OR: [{ id: { in: ids } }, { shortId: { in: ids } }] },
        select: { id: true, shortId: true },
    });
    const byInput = new Map<string, string>();
    for (const item of found) {
        byInput.set(item.id, item.id);
        if (item.shortId) byInput.set(item.shortId, item.id);
    }
    const ownedIds = [...new Set(ids.map((id) => byInput.get(id)).filter((id): id is string => !!id))];
    const failed = ids.filter((id) => !byInput.has(id));
    return { ownedIds, failed };
}

export type BatchDeleteQuestionsInput = z.input<typeof batchDeleteSchema>;

/** 一次删除多道错题；返回实际删除数与未找到/不属于当前用户的 id */
export async function deleteQuestionsBatch(user: User, input: BatchDeleteQuestionsInput) {
    const parsed = batchDeleteSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? "Invalid batch delete input");
    }
    const { ownedIds, failed } = await resolveOwnedErrorItems(user.id, parsed.data.ids);
    const deleted = ownedIds.length > 0
        ? (await prisma.errorItem.deleteMany({ where: { id: { in: ownedIds }, userId: user.id } })).count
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
    const target = await prisma.subject.findUnique({
        where: { id: subjectId },
        select: { userId: true },
    });
    if (!target || target.userId !== user.id) {
        throw new McpToolError(`Notebook "${subjectId}" not found for this user`);
    }
    const { ownedIds, failed } = await resolveOwnedErrorItems(user.id, ids);
    const moved = ownedIds.length > 0
        ? (await prisma.errorItem.updateMany({
            where: { id: { in: ownedIds }, userId: user.id },
            data: { subjectId },
        })).count
        : 0;
    return { moved, failed };
}

const createImportTaskMcpSchema = z.object({
    clientRequestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional()
        .describe("Idempotency key; repeated submissions return the same task"),
    questionText: z.string().trim().min(1).max(20000).optional().describe("Question text to recognize; provide this or imageBase64"),
    imageBase64: z.string().max(15 * 1024 * 1024).optional()
        .describe("Question image data URL (jpeg/png/webp); provide this or questionText"),
    language: z.enum(["zh", "en"]).default("zh"),
    notebookId: z.string().max(100).optional().describe("Target notebook id; the recognized question is saved here"),
    referenceNotebookId: z.string().max(100).optional().describe("Notebook used as the tag candidate scope"),
    paperLevel: z.string().max(MAX_PAPER_LEVEL_LENGTH).optional(),
    source: z.string().trim().max(200).optional(),
    mode: z.enum(["auto"]).optional().describe("auto skips manual review and saves directly"),
}).refine((value) => !!value.questionText || !!value.imageBase64, {
    message: "questionText or imageBase64 is required",
});

export type CreateImportTaskMcpInput = z.input<typeof createImportTaskMcpSchema>;

/**
 * 创建文字或图片识别任务：后台执行 OCR/解析，返回任务 id 与状态；额度按 analyze（图片）或 reanswer（文字）计入当前用户。
 * 用 get_import_task 轮询结果；失败后用 retry_import_task 重试，已有识别结果时只重试保存。
 */
export async function createImportTaskForUser(user: User, input: CreateImportTaskMcpInput) {
    const parsed = createImportTaskMcpSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? "Invalid import task input");
    }
    const {
        clientRequestId, questionText, imageBase64, language, notebookId, referenceNotebookId, paperLevel, source, mode,
    } = parsed.data;
    const common = {
        clientRequestId: clientRequestId ?? `mcp-${randomUUID().replace(/-/g, "")}`,
        language,
        subjectId: referenceNotebookId ?? null,
        targetSubjectId: notebookId ?? null,
        paperLevel: paperLevel ?? null,
        source: source ?? null,
        mode,
    };
    const result = imageBase64
        ? await createImportTask(user, { ...common, imageBase64 })
        : await createTextImportTask(user, { ...common, questionText });
    if ("response" in result) {
        await readJsonResponse(result.response);
        throw new McpToolError("Import task creation failed");
    }
    return result;
}

/** 读取当前用户的识别任务状态与结果；不存在时返回工具错误 */
export async function getImportTaskForUser(user: Pick<User, "id">, id: string) {
    const task = await getImportTask(user, id);
    if (!task) throw new McpToolError(`Import task "${id}" not found`);
    return task;
}

/** 重试失败任务；已有识别结果时不重新调用 AI（只重试保存） */
export async function retryImportTaskForUser(user: User, id: string) {
    const response = await retryImportTask(user, id);
    return readJsonResponse(response);
}

export interface ListTagsInput {
    subject: string;
    tagSet?: string;
    query?: string;
    flat?: boolean;
}

interface TagTreeNode {
    id: string;
    name: string;
    code: string | null;
    isSystem: boolean;
    children: TagTreeNode[];
}

function buildTagTree(tags: KnowledgeTag[]): TagTreeNode[] {
    const nodes = new Map<string, TagTreeNode>();
    const roots: TagTreeNode[] = [];
    for (const tag of tags) {
        nodes.set(tag.id, { id: tag.id, name: tag.name, code: tag.code, isSystem: tag.isSystem, children: [] });
    }
    for (const tag of tags) {
        const node = nodes.get(tag.id)!;
        const parent = tag.parentId ? nodes.get(tag.parentId) : undefined;
        if (parent) parent.children.push(node);
        else roots.push(node);
    }
    return roots;
}

export async function listTags(userId: string, input: ListTagsInput) {
    const tagSet = input.tagSet?.trim() || "default";
    const tags = await prisma.knowledgeTag.findMany({
        where: {
            subject: input.subject,
            tagSet,
            OR: [{ isSystem: true }, { userId }],
            ...(input.query ? { name: { contains: input.query } } : {}),
        },
        orderBy: [{ order: "asc" }, { name: "asc" }],
    });

    if (input.flat !== false) {
        const leaves = tags.filter((tag) => !tags.some((other) => other.parentId === tag.id));
        return {
            tags: leaves.map((tag) => {
                const parent = tag.parentId ? tags.find((item) => item.id === tag.parentId) : null;
                return {
                    id: tag.id,
                    name: tag.name,
                    isSystem: tag.isSystem,
                    parentId: tag.parentId,
                    parentName: parent?.name ?? null,
                };
            }),
        };
    }

    return { tags: buildTagTree(tags) };
}

export interface ListDueReviewsInput {
    notebookId?: string;
    /** 只选关联了该知识点标签的错题 */
    tag?: string;
    /** 按上次作答结果筛选：any 不限 / correct 上次答对 / wrong 上次答错（未作答不算任一） */
    lastResult?: ExamLastResult;
    page?: number;
    pageSize?: number;
}

/** 上次作答是否命中筛选：未作答的题在 correct/wrong 下都不算 */
function matchesLastResult(records: ReviewRecord[] | undefined, wanted: ExamLastResult): boolean {
    if (wanted === 'any') return true;
    const last = records?.[records.length - 1];
    if (!last) return false;
    return wanted === 'correct' ? last.result === 'correct' : last.result === 'wrong';
}

/** 今日待复习：按作答历史推算到期的错题，最早到期的排在前面 */
export async function listDueReviews(userId: string, input: ListDueReviewsInput) {
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(MIN_PAGE_SIZE, input.pageSize ?? DEFAULT_PAGE_SIZE));
    const timeZone = getAppTimeZone();
    const now = new Date();

    const [candidates, answeredRecords] = await Promise.all([
        prisma.errorItem.findMany({
            where: {
                userId,
                ...(input.notebookId ? { subjectId: input.notebookId } : {}),
                ...(input.tag ? { tags: { some: { name: input.tag } } } : {}),
            },
            select: { id: true, createdAt: true },
        }),
        prisma.practiceRecord.findMany({
            where: { userId, errorItemId: { not: null }, result: { in: ["correct", "wrong"] } },
            select: { errorItemId: true, result: true, createdAt: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        }),
    ]);

    const recordsByItem = new Map<string, ReviewRecord[]>();
    for (const { errorItemId, result, createdAt } of answeredRecords) {
        if (!errorItemId) continue;
        const records = recordsByItem.get(errorItemId);
        if (records) records.push({ result, createdAt });
        else recordsByItem.set(errorItemId, [{ result, createdAt }]);
    }

    const masteryThreshold = await getMasteryThreshold(userId);
    const due = candidates
        .map((item) => ({
            id: item.id,
            plan: getReviewPlan(item.createdAt, recordsByItem.get(item.id) ?? [], timeZone),
        }))
        .filter(({ plan }) => isReviewDue(plan, timeZone, now))
        .filter(({ id }) => matchesLastResult(recordsByItem.get(id), input.lastResult ?? 'any'))
        .sort((a, b) => a.plan.nextReviewAt!.getTime() - b.plan.nextReviewAt!.getTime());

    const pageEntries = due.slice((page - 1) * pageSize, page * pageSize);
    const items = await prisma.errorItem.findMany({
        where: { id: { in: pageEntries.map(({ id }) => id) } },
        select: {
            id: true,
            shortId: true,
            questionText: true,
            masteryProbability: true,
            createdAt: true,
            subject: { select: { id: true, name: true } },
            tags: { select: { id: true, name: true } },
            _count: PRACTICE_RECORD_COUNT,
        },
    });
    const itemById = new Map(items.map((item) => [item.id, item]));

    return {
        items: pageEntries.flatMap(({ id, plan }) => {
            const found = itemById.get(id);
            if (!found) return [];
            const { _count, ...item } = found;
            return [{
                ...item,
                masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, masteryThreshold),
                reviewStage: plan.stage,
                nextReviewAt: plan.nextReviewAt,
            }];
        }),
        total: due.length,
        page,
        pageSize,
        totalPages: Math.ceil(due.length / pageSize),
    };
}

/** 按主键游标分批读取薄弱标签聚合所需的轻字段，避免大错题本一次展开全部关系 */
async function collectWeakTagSources(
    where: Prisma.ErrorItemWhereInput,
    recentStart: Date,
    recentEnd: Date,
): Promise<WeakTagSourceItem[]> {
    const BATCH_SIZE = 500;
    const sourceItems: WeakTagSourceItem[] = [];
    let cursor: { id: string } | undefined;
    for (;;) {
        const items = await prisma.errorItem.findMany({
            where,
            orderBy: { id: "asc" },
            ...(cursor ? { cursor, skip: 1 } : {}),
            take: BATCH_SIZE,
            select: {
                id: true,
                subjectId: true,
                subject: { select: { name: true } },
                masteryProbability: true,
                tags: { select: { name: true, tagSet: true } },
                _count: PRACTICE_RECORD_COUNT,
                practiceRecords: {
                    where: {
                        result: { in: ["correct", "wrong", "not_attempted"] },
                        createdAt: { gte: recentStart, lt: recentEnd },
                    },
                    select: { result: true, source: true },
                },
            },
        });
        sourceItems.push(...items.map((item) => ({
            id: item.id,
            subjectId: item.subjectId,
            subjectName: item.subject?.name ?? null,
            masteryProbability: item.masteryProbability,
            tags: item.tags,
            practiceRecordCount: item._count.practiceRecords,
            recentResults: item.practiceRecords
                .filter((record) => record.source !== "duplicate_import")
                .map((record) => record.result),
        })));
        if (items.length < BATCH_SIZE) break;
        cursor = { id: items[items.length - 1].id };
    }
    return sourceItems;
}

export interface GetWeakTagsInput {
    notebookId?: string;
    range?: StatsRange;
    limit?: number;
}

/** 薄弱知识点排行：按错题创建时间范围与学科聚合，取未掌握数 > 0 的前 N 个 */
export async function getWeakTags(userId: string, input: GetWeakTagsInput) {
    let subjectId: string | null = null;
    if (input.notebookId) {
        const notebook = await prisma.subject.findFirst({
            where: { id: input.notebookId, userId },
            select: { id: true, name: true },
        });
        if (!notebook) {
            throw new McpToolError(`Notebook "${input.notebookId}" not found for this user`);
        }
        subjectId = notebook.id;
    }

    const now = new Date();
    const timeZone = getAppTimeZone();
    const range = parseStatsRange(input.range ?? null);
    const rangeStart = getRangeStart(range, now, timeZone);
    const recentStart = getDayRange(now, timeZone, -29).start;
    const recentEnd = getDayRange(now, timeZone, 1).end;
    const masteryThreshold = await getMasteryThreshold(userId);

    const sourceItems = await collectWeakTagSources({
        userId,
        ...(subjectId ? { subjectId } : {}),
        ...(rangeStart ? { createdAt: { gte: rangeStart } } : {}),
    }, recentStart, recentEnd);

    return {
        weakTags: buildWeakTags(sourceItems, { masteryThreshold }, Math.min(50, Math.max(1, input.limit ?? 10))),
        range,
    };
}

export interface CreateExamInput {
    subjectIds: string[];
    tagNames?: string[];
    paperLevelIds?: string[];
    questionTypes?: string[];
    scope: ExamScope;
    count: number;
    pickRule?: ExamPickRule;
    lastResult?: ExamLastResult;
    balanceByTag?: boolean;
    difficulty?: string;
    mode?: ExamMode;
    title?: string;
    language?: 'zh' | 'en';
    source?: string;
    questionIds?: string[];
    parallel?: boolean;
}

export interface CreatedExamPaper {
    id: string;
    title: string;
    questionCount: number;
}

export interface CreateExamResult {
    papers: CreatedExamPaper[];
    requestedCount: number;
    warning?: string;
    error?: string;
}

/**
 * 按条件组卷：复用 Web 端选题来源、A/B 平行卷分配与试卷创建逻辑。
 * generate 模式消耗 exam 额度并后台生成新题；original 模式直接复制原题快照。
 * 源题不足、卷别非法、额度不足与 B 卷额度不足分别返回明确错误码。
 */
export async function createExam(user: User, input: CreateExamInput): Promise<CreateExamResult> {
    const subjectIds = [...new Set(input.subjectIds)];
    const notebooks = await prisma.subject.findMany({
        where: { id: { in: subjectIds }, userId: user.id },
        select: { id: true, name: true },
    });
    if (notebooks.length === 0) {
        throw new McpToolError('NO_SOURCE_ITEMS: no owned notebook matched subjectIds');
    }

    if (input.paperLevelIds && input.paperLevelIds.length > 0) {
        const validGroups = await prisma.paperGroup.count({
            where: { id: { in: input.paperLevelIds }, userId: user.id },
        });
        if (validGroups !== input.paperLevelIds.length) {
            throw new McpToolError('INVALID_PAPER_LEVEL: paper level group does not belong to this user');
        }
    }

    const idEntries = input.questionIds && input.questionIds.length > 0
        ? parseQuestionIdEntries(input.questionIds)
        : [];
    const requestedCount = idEntries.length > 0 ? idEntries.length : input.count;
    const source = input.source ?? DEFAULT_EXAM_SOURCE;
    const provider = getExamSourceProvider(source);
    if (!provider) {
        throw new McpToolError(`INVALID_SOURCE: unknown exam source "${source}"`);
    }

    const mode = input.mode ?? 'generate';
    const parallel = input.parallel === true;
    const sources = await provider.select(user.id, {
        subjectIds: notebooks.map((notebook) => notebook.id),
        tagNames: input.tagNames,
        paperLevelIds: input.paperLevelIds,
        questionTypes: input.questionTypes,
        scope: input.scope,
        count: idEntries.length > 0 ? idEntries.length : parallel ? input.count * 2 : input.count,
        pickRule: input.pickRule,
        requireQuestionText: mode === 'original',
        source,
        difficulty: mode === 'generate' ? input.difficulty : undefined,
        lastResult: input.lastResult,
        balanceByTag: input.balanceByTag,
        questionIds: input.questionIds,
    });
    if (sources.length === 0) {
        throw new McpToolError('NO_SOURCE_ITEMS: no question matched the selection');
    }

    const baseTitle = input.title
        || `${notebooks.map((notebook) => notebook.name).join('、')} ${formatDateTime(new Date(), 'yyyy-MM-dd HH:mm', getAppTimeZone())}`;
    const buildPaperArgs = (title: string, selectedSources: typeof sources): Parameters<typeof createExamPaperFromSources>[0] => ({
        userId: user.id,
        mode,
        title,
        scope: input.scope,
        difficulty: input.difficulty ?? 'medium',
        requestedCount,
        subjectIdsJson: JSON.stringify(notebooks.map((notebook) => notebook.id)),
        tagNamesJson: input.tagNames && input.tagNames.length > 0 ? JSON.stringify(input.tagNames) : null,
        sourceKey: source,
        sources: selectedSources,
        language: input.language,
    });

    const papers: CreatedExamPaper[] = [];
    let warning: string | undefined;
    let error: string | undefined;

    if (parallel) {
        const suffixA = input.language === 'en' ? ' (Paper A)' : '（A 卷）';
        const suffixB = input.language === 'en' ? ' (Paper B)' : '（B 卷）';
        const split = splitParallelSources(sources, input.count);
        warning = split.warning ?? undefined;

        if (mode === 'generate') {
            if (!input.difficulty) {
                throw new McpToolError('DIFFICULTY_REQUIRED: difficulty is required for generate mode');
            }
            const limitedA = await consumeAiQuota(user, 'exam');
            if (limitedA) throw await quotaRejectionError(limitedA);
            const createdA = await createExamPaperFromSources({
                ...buildPaperArgs(baseTitle + suffixA, split.paperA),
                logLabel: 'MCP parallel exam paper A created',
            });
            papers.push({
                id: createdA.id,
                title: createdA.title,
                questionCount: createdA._count.questions,
            });

            const limitedB = await consumeAiQuota(user, 'exam');
            if (limitedB) {
                error = 'PARALLEL_B_QUOTA_EXCEEDED';
            } else if (split.paperB.length > 0) {
                const createdB = await createExamPaperFromSources({
                    ...buildPaperArgs(baseTitle + suffixB, split.paperB),
                    logLabel: 'MCP parallel exam paper B created',
                });
                papers.push({
                    id: createdB.id,
                    title: createdB.title,
                    questionCount: createdB._count.questions,
                });
            }
        } else {
            const createdA = await createExamPaperFromSources({
                ...buildPaperArgs(baseTitle + suffixA, split.paperA),
                logLabel: 'MCP parallel original exam paper A created',
            });
            papers.push({
                id: createdA.id,
                title: createdA.title,
                questionCount: createdA._count.questions,
            });
            if (split.paperB.length > 0) {
                const createdB = await createExamPaperFromSources({
                    ...buildPaperArgs(baseTitle + suffixB, split.paperB),
                    logLabel: 'MCP parallel original exam paper B created',
                });
                papers.push({
                    id: createdB.id,
                    title: createdB.title,
                    questionCount: createdB._count.questions,
                });
            }
        }
    } else if (mode === 'original') {
        const paper = await createExamPaperFromSources({
            ...buildPaperArgs(baseTitle, sources),
            logLabel: 'MCP original exam paper created',
        });
        papers.push({ id: paper.id, title: paper.title, questionCount: paper._count.questions });
    } else {
        if (!input.difficulty) {
            throw new McpToolError('DIFFICULTY_REQUIRED: difficulty is required for generate mode');
        }
        const limited = await consumeAiQuota(user, 'exam');
        if (limited) throw await quotaRejectionError(limited);
        const paper = await createExamPaperFromSources(buildPaperArgs(baseTitle, sources));
        papers.push({ id: paper.id, title: paper.title, questionCount: paper._count.questions });
    }

    return {
        papers,
        requestedCount,
        ...(warning ? { warning } : {}),
        ...(error ? { error } : {}),
    };
}

export interface GetExamInput {
    id: string;
}

/** 查询一份试卷的题目与批改进度；服务重启中断的后台生成会在查看时自动续上 */
export async function getExam(userId: string, input: GetExamInput) {
    const paper = await prisma.examPaper.findUnique({
        where: { id: input.id },
        select: {
            id: true,
            userId: true,
            title: true,
            status: true,
            scope: true,
            difficulty: true,
            mode: true,
            requestedCount: true,
            groupByType: true,
            resultsRecordedAt: true,
            createdAt: true,
            questions: {
                orderBy: { order: 'asc' },
                select: {
                    id: true,
                    order: true,
                    status: true,
                    sourceShortId: true,
                    errorItemId: true,
                    questionText: true,
                    answerText: true,
                    analysis: true,
                    score: true,
                    questionType: true,
                    errorItem: { select: { id: true, shortId: true, seqNo: true, subject: { select: { name: true } } } },
                    practiceRecords: {
                        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                        select: { id: true, result: true, createdAt: true },
                    },
                },
            },
        },
    });
    if (!paper || paper.userId !== userId) {
        throw new McpToolError(`EXAM_NOT_FOUND: paper "${input.id}" not found for this user`);
    }

    if (paper.status === 'generating' && !isPaperGenerating(paper.id)) {
        void generateExamPaper(paper.id);
    }

    const { userId: _userId, questions, ...rest } = paper;
    const ready = questions.filter((question) => question.status === 'ready');
    return {
        paper: rest,
        questions: questions.map(({ errorItem, practiceRecords, ...question }) => ({
            ...question,
            notebookName: errorItem?.subject?.name ?? null,
            sourceSeqNo: errorItem?.seqNo ?? null,
            attempts: practiceRecords,
        })),
        gradedCount: ready.filter((question) => question.practiceRecords.length > 0).length,
        totalCount: ready.length,
    };
}

const examResultsSchema = z.object({
    paperId: z.string().min(1),
    takenAt: z.string().datetime({ offset: true }).optional(),
    results: z.array(z.object({
        questionId: z.string().min(1),
        result: z.enum(PRACTICE_RESULTS as ['correct', 'wrong', 'not_attempted']).nullable(),
    })).min(1).max(100),
});

export type RecordExamResultsInput = z.input<typeof examResultsSchema>;

/** 录入一次试卷结果，写入原题的举一反三记录并触发掌握概率重新评估 */
export async function recordExamResultsForUser(user: User, input: RecordExamResultsInput) {
    const parsed = examResultsSchema.safeParse(input);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new McpToolError(`Invalid exam results: ${issue?.message ?? 'unknown error'}`);
    }

    const takenAt = parsed.data.takenAt ? new Date(parsed.data.takenAt) : new Date();
    try {
        const affected = await recordExamResults(parsed.data.paperId, user.id, takenAt, parsed.data.results);
        scheduleMasteryEvaluation(affected);
        return { affectedCount: affected.length, affectedIds: affected };
    } catch (error) {
        if (error instanceof Error && error.message === 'EXAM_NOT_FOUND') {
            throw new McpToolError(`EXAM_NOT_FOUND: paper "${parsed.data.paperId}" not found for this user`);
        }
        throw error;
    }
}

export interface GetMasteryStatsInput {
    notebookId?: string;
    gradeSemester?: string;
    tag?: string;
    range?: StatsRange;
    limit?: number;
}

/** 按学科、年级与知识点统计掌握分布与薄弱点（错题创建时间范围口径） */
export async function getMasteryStats(userId: string, input: GetMasteryStatsInput) {
    const subject = await resolveStatsSubjectId(userId, input.notebookId ?? null);
    if (input.notebookId && !subject) {
        throw new McpToolError(`Notebook "${input.notebookId}" not found for this user`);
    }

    const now = new Date();
    const timeZone = getAppTimeZone();
    const range = parseStatsRange(input.range ?? null);
    const rangeStart = getRangeStart(range, now, timeZone);
    const recentStart = getDayRange(now, timeZone, -29).start;
    const recentEnd = getDayRange(now, timeZone, 1).end;
    const masteryThreshold = await getMasteryThreshold(userId);

    const baseWhere: Prisma.ErrorItemWhereInput = {
        userId,
        ...(subject ? { subjectId: subject.id } : {}),
        ...(input.gradeSemester ? { gradeSemester: input.gradeSemester } : {}),
        ...(input.tag ? { tags: { some: { name: input.tag } } } : {}),
        ...(rangeStart ? { createdAt: { gte: rangeStart } } : {}),
    };

    const [total, newCount, reviewingCount, masteredCount, subjectGroups, gradeGroups, sourceItems] = await Promise.all([
        prisma.errorItem.count({ where: baseWhere }),
        prisma.errorItem.count({ where: { AND: [baseWhere, masteryStatusWhere('new', masteryThreshold)] } }),
        prisma.errorItem.count({ where: { AND: [baseWhere, masteryStatusWhere('reviewing', masteryThreshold)] } }),
        prisma.errorItem.count({ where: { AND: [baseWhere, masteryStatusWhere('mastered', masteryThreshold)] } }),
        prisma.errorItem.groupBy({ by: ['subjectId'], where: baseWhere, _count: { id: true } }),
        prisma.errorItem.groupBy({ by: ['gradeSemester'], where: baseWhere, _count: { id: true } }),
        collectWeakTagSources(baseWhere, recentStart, recentEnd),
    ]);

    const subjectIds = subjectGroups
        .map((group) => group.subjectId)
        .filter((id): id is string => id !== null);
    const subjects = await prisma.subject.findMany({
        where: { id: { in: subjectIds } },
        select: { id: true, name: true },
    });
    const subjectNameMap = new Map(subjects.map((item) => [item.id, item.name]));

    return {
        range,
        ...(subject ? { subjectId: subject.id, subjectName: subject.name } : {}),
        totals: {
            total,
            new: newCount,
            reviewing: reviewingCount,
            mastered: masteredCount,
            masteryRate: total > 0 ? Number(((masteredCount / total) * 100).toFixed(1)) : 0,
        },
        subjectDistribution: subjectGroups.map((group) => ({
            subjectId: group.subjectId,
            subjectName: group.subjectId ? (subjectNameMap.get(group.subjectId) ?? 'Unknown') : 'Unknown',
            count: group._count.id,
        })),
        gradeDistribution: gradeGroups.map((group) => ({
            gradeSemester: group.gradeSemester,
            count: group._count.id,
        })),
        weakTags: buildWeakTags(sourceItems, { masteryThreshold }, Math.min(50, Math.max(1, input.limit ?? 10))),
    };
}

const logger = createLogger('mcp:service');

const DIFFICULTIES = ['easy', 'medium', 'hard', 'harder'] as const;
const PRACTICE_SOURCES = ['practice', 'manual', 'review'] as const;

/** 把 consumeAiQuota 的拒绝响应转成工具错误；文本带上 code，供客户端识别（如 AI_QUOTA_INSUFFICIENT） */
async function quotaRejectionError(rejection: Response): Promise<McpToolError> {
    const body = await rejection.clone().json().catch(() => null) as { code?: unknown; message?: unknown } | null;
    const code = typeof body?.code === 'string' ? body.code : 'AI_QUOTA_INSUFFICIENT';
    const message = typeof body?.message === 'string' ? body.message : 'AI quota is insufficient';
    return new McpToolError(`${code}: ${message}`);
}

const recordPracticeSchema = z.object({
    errorItemId: z.string().min(1).optional(),
    practiceQuestionId: z.string().min(1).optional(),
    result: z.enum(PRACTICE_RESULTS as [string, ...string[]]).optional(),
    isCorrect: z.boolean().nullable().optional(),
    subject: z.string().max(50).nullable().optional(),
    difficulty: z.string().max(20).nullable().optional(),
    questionText: z.string().max(20000).nullable().optional(),
    answerText: z.string().max(20000).nullable().optional(),
    analysis: z.string().max(50000).nullable().optional(),
    mistakeAnalysis: z.string().max(50000).nullable().optional(),
    figureSvg: z.string().max(MAX_FIGURE_SVG_LENGTH).nullable().optional(),
    // manual：在错题详情中直接录入结果，不附带新题；review：在今日复习中按顺序作答
    source: z.enum(PRACTICE_SOURCES).optional(),
    takenAt: z.string().datetime({ offset: true }).optional(),
}).refine((value) => value.errorItemId || value.practiceQuestionId, {
    message: 'errorItemId or practiceQuestionId is required',
    path: ['errorItemId'],
});

export type RecordPracticeResultInput = z.input<typeof recordPracticeSchema>;

/** 记录一次作答结果：校验题目归属、补齐题目字段，并更新掌握概率与复习排期 */
export async function recordPracticeResult(user: User, input: RecordPracticeResultInput) {
    const parsed = recordPracticeSchema.safeParse(input);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new McpToolError(`Invalid practice record: ${issue?.message ?? 'unknown error'}`);
    }

    let errorItemId = parsed.data.errorItemId;
    const practiceQuestionId = parsed.data.practiceQuestionId;
    let { difficulty, questionText, answerText, analysis } = parsed.data;
    const mistakeAnalysis = parsed.data.mistakeAnalysis;
    let questionFigureSvg: string | null = null;
    let subject = parsed.data.subject;
    const source = parsed.data.source ?? 'practice';
    const figureSvg = sanitizeFigureSvg(parsed.data.figureSvg);
    // 兼容只传 isCorrect 的调用方
    const result = parsed.data.result
        ?? (parsed.data.isCorrect === true ? 'correct' : parsed.data.isCorrect === false ? 'wrong' : undefined);

    const userId = user.id;
    const requestedErrorItemId = errorItemId;

    // errorItemId 同时接受 CUID 与 6 位短 ID；先解析为 CUID，再与练习题目的关联比对
    if (errorItemId) {
        const resolved = await prisma.errorItem.findFirst({
            where: { userId, OR: [{ id: errorItemId }, { shortId: errorItemId }] },
            select: { id: true },
        });
        if (!resolved) {
            throw new McpToolError(`Item "${requestedErrorItemId}" not found for this user`);
        }
        errorItemId = resolved.id;
    }

    // 历史题作答：校验题目归属，并从题目补齐原题、学科与难度
    if (practiceQuestionId) {
        const question = await prisma.practiceQuestion.findUnique({
            where: { id: practiceQuestionId },
            select: {
                userId: true,
                errorItemId: true,
                subject: true,
                difficulty: true,
                questionText: true,
                answerText: true,
                analysis: true,
                figureSvg: true,
            },
        });
        if (!question || question.userId !== userId) {
            throw new McpToolError(`Practice question "${practiceQuestionId}" not found for this user`);
        }
        if (errorItemId && question.errorItemId && errorItemId !== question.errorItemId) {
            throw new McpToolError('Practice question does not belong to this item');
        }
        errorItemId ??= question.errorItemId ?? undefined;
        subject ??= question.subject;
        difficulty ??= question.difficulty;
        questionText ??= question.questionText;
        answerText ??= question.answerText;
        analysis ??= question.analysis;
        questionFigureSvg = sanitizeFigureSvg(question.figureSvg);
    }

    // 关联原题时校验归属，防止写入他人的错题
    if (errorItemId) {
        const item = await prisma.errorItem.findUnique({
            where: { id: errorItemId },
            select: { userId: true, subject: { select: { name: true } } },
        });
        if (!item || item.userId !== userId) {
            throw new McpToolError(`Item "${errorItemId}" not found for this user`);
        }
        subject ??= item.subject?.name ?? null;
    }

    const isCorrect = result ? result === 'correct' : parsed.data.isCorrect;

    const record = await prisma.practiceRecord.create({
        data: {
            userId,
            subject,
            difficulty,
            isCorrect,
            ...(practiceQuestionId ? { practiceQuestionId } : {}),
            ...(errorItemId ? { errorItemId } : {}),
            ...((errorItemId || practiceQuestionId) ? {
                result,
                questionText,
                answerText,
                analysis,
                mistakeAnalysis,
                figureSvg: figureSvg ?? questionFigureSvg,
                source,
            } : {}),
            ...(parsed.data.takenAt ? { createdAt: new Date(parsed.data.takenAt) } : {}),
        },
    });

    if (errorItemId && result) {
        if (source === 'review' && result === 'correct') {
            // 顺序复习中明确做对，直接标记为已掌握，不必等待后台评估
            await prisma.errorItem.update({
                where: { id: errorItemId },
                data: {
                    masteryProbability: 1,
                    masteryLevel: masteryLevelOf('mastered'),
                    masterySource: 'rule',
                    masteryReason: '顺序复习做对，标记为已掌握',
                    masteryEvaluatedAt: new Date(),
                },
            });
        } else {
            scheduleMasteryEvaluation([errorItemId]);
        }
    }

    return record;
}

export interface GenerateVariantInput {
    errorItemId: string;
    language?: 'zh' | 'en';
    difficulty?: 'easy' | 'medium' | 'hard' | 'harder';
    source?: 'ai' | 'bank' | 'bankVariant';
    bankId?: string;
}

/** 同步生成一道变式题（AI 或真题库），消耗一次 practice 额度并暂存为最近一次练习 */
export async function generateVariant(user: User, input: GenerateVariantInput) {
    const parsed = generatePracticeSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid generate variant input');
    }
    const { errorItemId, language, difficulty, source, bankId } = parsed.data;

    // errorItemId 同时接受 CUID 与 6 位短 ID；后续写入一律使用解析出的 CUID
    const errorItemWithSubject = await prisma.errorItem.findFirst({
        where: { userId: user.id, OR: [{ id: errorItemId }, { shortId: errorItemId }] },
        include: { subject: true, tags: { select: { name: true } } },
    });
    // 只能基于自己的错题生成，否则等于间接读取他人题目
    if (!errorItemWithSubject) {
        throw new McpToolError(`Item "${errorItemId}" not found for this user`);
    }
    const resolvedErrorItemId = errorItemWithSubject.id;

    let tags: string[] = Array.isArray(errorItemWithSubject.tags)
        ? errorItemWithSubject.tags.map((tag) => tag.name)
        : [];
    if (tags.length === 0) {
        try {
            const parsedTags: unknown = JSON.parse(errorItemWithSubject.knowledgePoints || "[]");
            tags = Array.isArray(parsedTags) ? parsedTags.filter((tag): tag is string => typeof tag === 'string') : [];
        } catch {
            tags = [];
        }
    }

    // 按目标防重复：同一错题同一时刻只允许一个「举一反三」任务，预占失败时不扣额度、不调用 AI
    const target = `error-item:${resolvedErrorItemId}:practice`;
    const handle = reserveBackgroundTask({
        userId: user.id,
        kind: 'practice',
        subject: describeQuestion(errorItemWithSubject),
        link: `/error-items/${resolvedErrorItemId}`,
        target,
    });
    if (!handle) {
        throw new McpToolError(
            `TASK_ALREADY_RUNNING: another practice task is running for this item (${findRunningTask(user.id, target)?.id ?? 'unknown'})`,
        );
    }

    const selectionInput = {
        errorItem: {
            id: errorItemWithSubject.id,
            questionText: errorItemWithSubject.questionText,
            subject: errorItemWithSubject.subject
                ? {
                    name: errorItemWithSubject.subject.name,
                    stage: errorItemWithSubject.subject.stage,
                    subjectKey: errorItemWithSubject.subject.subjectKey,
                }
                : null,
        },
        tagNames: tags,
        difficulty: difficulty ?? 'medium',
        bankId: bankId ?? null,
    };

    let practiceQuestion: ParsedQuestion;
    if (source === 'bank') {
        // 真题库选题不调用 AI、不消耗额度
        const selected = await runReservedTask(handle, () => selectBankQuestion(selectionInput));
        if (!selected) {
            handle.cancel();
            throw new McpToolError('BANK_NO_MATCH: no bank question matches this item');
        }
        practiceQuestion = selected.question;
    } else if (source === 'bankVariant') {
        // 先按知识点选题库题目，再让 AI 以该题为原题生成变式题：选题失败时不扣额度
        const outcome = await runReservedTask(handle, async () => {
            const selected = await selectBankQuestion(selectionInput);
            if (!selected) {
                handle.cancel();
                return { kind: 'no-match' as const };
            }
            const limited = await serializeWrite(() => consumeAiQuota(user, 'practice'));
            if (limited) {
                handle.cancel();
                return { kind: 'limited' as const, limited };
            }
            const aiService = await getAIService({ userId: user.id, kind: 'practice' });
            const similarQuestion = await aiService.generateSimilarQuestion(
                selected.question.questionText,
                selected.question.knowledgePoints.length > 0 ? selected.question.knowledgePoints : tags,
                language,
                difficulty || 'medium',
                selected.question.gradeSemester,
                selected.question.figureSvg,
            );
            similarQuestion.subject = selected.question.subject;
            return { kind: 'ok' as const, question: similarQuestion };
        });
        if (outcome.kind === 'no-match') {
            throw new McpToolError('BANK_NO_MATCH: no bank question matches this item');
        }
        if (outcome.kind === 'limited') {
            throw await quotaRejectionError(outcome.limited);
        }
        practiceQuestion = outcome.question;
    } else {
        const outcome = await runReservedTask(handle, async () => {
            const limited = await serializeWrite(() => consumeAiQuota(user, 'practice'));
            if (limited) {
                handle.cancel();
                return { kind: 'limited' as const, limited };
            }
            const aiService = await getAIService({ userId: user.id, kind: 'practice' });
            const similarQuestion = await aiService.generateSimilarQuestion(
                errorItemWithSubject.questionText || "",
                tags,
                language,
                difficulty || 'medium',
                errorItemWithSubject.gradeSemester,
                errorItemWithSubject.figureSvg,
            );
            // 学科取数据库中的真实学科名；AI 输出不在学科列表内时按「其他」
            const validSubjects = ["数学", "科学", "物理", "化学", "生物", "英语", "语文", "历史", "地理", "政治", "其他"] as const;
            const subjectName = errorItemWithSubject.subject?.name || "其他";
            similarQuestion.subject = (validSubjects as readonly string[]).includes(subjectName)
                ? subjectName as typeof validSubjects[number]
                : "其他";
            return { kind: 'ok' as const, question: similarQuestion };
        });
        if (outcome.kind === 'limited') {
            throw await quotaRejectionError(outcome.limited);
        }
        practiceQuestion = outcome.question;
    }

    // 暂存本次生成结果，下次进入练习页直接显示
    const lastPractice: LastPractice = {
        questionText: practiceQuestion.questionText,
        answerText: practiceQuestion.answerText,
        analysis: practiceQuestion.analysis,
        subject: practiceQuestion.subject,
        figureSvg: practiceQuestion.figureSvg ?? null,
        difficulty: DIFFICULTIES.find((value) => value === difficulty) ?? 'medium',
        source: source === 'bank' ? 'bank' : source === 'bankVariant' ? 'bankVariant' : 'ai',
        generatedAt: new Date().toISOString(),
    };
    // 每次生成都新增一条历史题，并同步暂存字段；写入失败时明确返回 saved: false
    let practiceQuestionId: string | null = null;
    let saved = false;
    try {
        const created = await runSerializedTransaction(async (tx) => {
            const question = await tx.practiceQuestion.create({
                data: {
                    userId: user.id,
                    errorItemId: resolvedErrorItemId,
                    subject: lastPractice.subject ?? null,
                    difficulty: lastPractice.difficulty,
                    source: lastPractice.source ?? 'ai',
                    questionText: lastPractice.questionText,
                    answerText: lastPractice.answerText,
                    analysis: lastPractice.analysis,
                    figureSvg: lastPractice.figureSvg ?? null,
                    generatedAt: new Date(lastPractice.generatedAt),
                },
            });
            await tx.errorItem.update({
                where: { id: resolvedErrorItemId },
                data: { lastPractice: serializeLastPractice(lastPractice) },
            });
            return question;
        });
        practiceQuestionId = created.id;
        saved = true;
    } catch (error) {
        logger.warn({ error, errorItemId: resolvedErrorItemId }, 'Failed to persist generated practice question');
    }

    return {
        ...practiceQuestion,
        difficulty: lastPractice.difficulty,
        source: lastPractice.source,
        generatedAt: lastPractice.generatedAt,
        practiceQuestionId,
        saved,
    };
}

export interface GetVariantInput {
    errorItemId: string;
}

/** 读取该错题最近一次生成的变式题；没有时返回 { practice: null } */
export async function getVariant(userId: string, input: GetVariantInput): Promise<{ practice: LastPractice | null }> {
    const item = await prisma.errorItem.findFirst({
        where: { userId, OR: [{ id: input.errorItemId }, { shortId: input.errorItemId }] },
        select: { lastPractice: true },
    });
    if (!item) {
        throw new McpToolError(`Item "${input.errorItemId}" not found for this user`);
    }
    return { practice: parseLastPractice(item.lastPractice) };
}

const gradeAnswerSchema = z.object({
    errorItemId: z.string().trim().min(1).optional(),
    practiceQuestionId: z.string().trim().min(1).optional(),
    userAnswer: z.string().trim().min(1).max(5000),
    language: z.enum(['zh', 'en']).optional(),
}).refine((value) => value.errorItemId || value.practiceQuestionId, {
    message: 'errorItemId or practiceQuestionId is required',
    path: ['errorItemId'],
});

export type GradeAnswerInput = z.input<typeof gradeAnswerSchema>;

/** 由 AI 对照已存题目与标准答案判定作答；消耗一次 grade 额度 */
export async function gradeAnswer(user: User, input: GradeAnswerInput) {
    const parsed = gradeAnswerSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid grading request');
    }
    const { errorItemId, practiceQuestionId, userAnswer, language } = parsed.data;

    // 历史题直接读取已保存的题目与答案；旧流程仍读取错题的最近一次生成结果
    let practice: { questionText: string; answerText: string; analysis: string } | null = null;
    if (practiceQuestionId) {
        const stored = await prisma.practiceQuestion.findUnique({
            where: { id: practiceQuestionId },
            select: { userId: true, questionText: true, answerText: true, analysis: true },
        });
        practice = stored && stored.userId === user.id
            ? { questionText: stored.questionText, answerText: stored.answerText, analysis: stored.analysis }
            : null;
    } else if (errorItemId) {
        // errorItemId 同时接受 CUID 与 6 位短 ID
        const item = await prisma.errorItem.findFirst({
            where: { userId: user.id, OR: [{ id: errorItemId }, { shortId: errorItemId }] },
            select: { lastPractice: true },
        });
        practice = item ? parseLastPractice(item.lastPractice) : null;
    }
    if (!practice) {
        throw new McpToolError('Practice question not found');
    }

    const limited = await consumeAiQuota(user, 'grade');
    if (limited) {
        throw await quotaRejectionError(limited);
    }

    const aiService = await getAIService({ userId: user.id, kind: 'grade' });
    return aiService.gradeAnswer({
        questionText: practice.questionText,
        answerText: practice.answerText,
        analysis: practice.analysis,
        userAnswer,
        language,
    });
}

