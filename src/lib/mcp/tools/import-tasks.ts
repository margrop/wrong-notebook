import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { User } from "@prisma/client";
import { MAX_PAPER_LEVEL_LENGTH } from "@/lib/constants/paper-level";
import { createImportTask, createTextImportTask, getImportTask, retryImportTask } from "@/lib/import/import-tasks";
import { McpToolError, readJsonResponse } from "./shared";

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
