import "server-only";

import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { getAppVersion } from "@/lib/app-version";
import { listRoutableAccounts, resolveMcpTargetUser } from "@/lib/mcp/auth";
import type { User } from "@prisma/client";
import {
    NOTEBOOK_STAGES,
    NOTEBOOK_SUBJECTS,
} from "@/lib/notebook-scope";
import { MASTERY_STATUSES } from "@/lib/mastery-status";
import { PRACTICE_RESULTS } from "@/lib/mastery";
import { isQuestionTypeKey } from "@/lib/question/question-type";
import { MAX_FIGURE_SVG_LENGTH } from "@/lib/figure-svg";
import { MAX_PAPER_LEVEL_LENGTH } from "@/lib/constants/paper-level";
import { MAX_AI_IMAGE_BASE64_LENGTH } from "@/lib/schemas/ai";
import {
    addQuestion,
    addQuestionsBatch,
    analyzeGeogebraForMcp,
    analyzeQuestionForMcp,
    fixLatexForMcp,
    generateSvgAnimationForMcp,
    getBackgroundTaskForMcp,
    createExam,
    createImportTaskForUser,
    createNotebook,
    deleteQuestionsBatch,
    generateVariant,
    getExam,
    getImportTaskForUser,
    getMasteryStats,
    getQuestion,
    getVariant,
    getWeakTags,
    gradeAnswer,
    listDueReviews,
    listNotebooks,
    listQuestions,
    listTags,
    McpToolError,
    moveQuestionsBatch,
    redrawFigureForMcp,
    reanswerQuestionForMcp,
    recordExamResultsForUser,
    recordPracticeResult,
    retagQuestionForMcp,
    retryImportTaskForUser,
    splitQuestionsForMcp,
    updateQuestionsBatch,
} from "@/lib/mcp/service";
import {
    EXAM_LAST_RESULTS,
    EXAM_MODES,
    EXAM_PICK_RULES,
    EXAM_SCOPES,
    MAX_EXAM_QUESTIONS,
} from "@/lib/exam/exam";

/** 把工具结果序列化为 MCP 文本内容；客户端按 JSON 解析 */
function jsonResult(value: unknown): CallToolResult {
    return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function toolError(message: string): CallToolResult {
    return { content: [{ type: "text", text: message }], isError: true };
}

const DIFFICULTIES = ["easy", "medium", "hard", "harder"] as const;
const PRACTICE_SOURCES = ["practice", "manual", "review"] as const;
/** 所有工具共用的可选目标账号：缺省回落 MCP_USER_EMAIL，指定时须在白名单内 */
const ACCOUNT_ARG = z.string().trim().max(200).optional().describe(
    "Target account email or unique username; defaults to MCP_USER_EMAIL; must be listed in MCP_ALLOWED_EMAILS",
);

/**
 * 为默认账号创建 MCP 服务器并注册全部工具。
 * 每次 HTTP 请求创建独立实例（无状态 Streamable HTTP），不跨请求保存会话状态。
 * 工具可传 account 切换目标账号；白名单由 MCP_ALLOWED_EMAILS 限定。
 */
export function createMcpServer(user: User, allowedEmails: string[] = []): McpServer {
    const server = new McpServer({
        name: "wrong-notebook",
        version: getAppVersion(),
    });

    /** 解析本次工具调用的目标账号；省略 account 时返回默认账号 */
    async function targetUser(args: { account?: string }): Promise<User> {
        const resolved = await resolveMcpTargetUser(user, args.account, allowedEmails);
        if (!resolved.ok) throw new McpToolError(resolved.message);
        return resolved.user;
    }

    server.registerTool(
        "list_notebooks",
        {
            title: "List notebooks",
            description: "List wrong-notebooks (错题本) the account owns or has accepted shared access to, with stage, subject, question count and role (owner/edit/read). Returns JSON.",
            inputSchema: {
                account: ACCOUNT_ARG,
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult({ notebooks: await listNotebooks((await targetUser(args)).id) }),
    );

    server.registerTool(
        "create_notebook",
        {
            title: "Create notebook",
            description: "Create a wrong-notebook for a school stage and subject. stage: primary/junior_high/senior_high/university. Primary allows math/english/chinese/science; other stages allow math/english/chinese/science/physics/chemistry/biology/history/geography/politics. Returns JSON.",
            inputSchema: {
                account: ACCOUNT_ARG,
                name: z.string().trim().min(1).describe("Notebook display name, unique per user"),
                stage: z.enum(NOTEBOOK_STAGES),
                subjectKey: z.enum(NOTEBOOK_SUBJECTS),
                tagSet: z.string().optional().describe("Knowledge tag set, defaults to 'default'"),
            },
        },
        async (args) => jsonResult({
            notebook: await createNotebook(await targetUser(args), args),
        }),
    );

    server.registerTool(
        "list_questions",
        {
            title: "List / search questions",
            description: "List error questions in owned and accepted shared notebooks with filters and pagination. Use notebookId, query text, tag name, mastery status, time range, grade semester, paper level or question types. Returns compact cards as JSON with masteryStatus.",
            inputSchema: {
                account: ACCOUNT_ARG,
                notebookId: z.string().optional().describe("Notebook (subject) id"),
                query: z.string().optional().describe("Text search in question, analysis, wrong answer and knowledge points; a 6-character short id also matches"),
                tag: z.string().optional().describe("Exact knowledge tag name"),
                chapter: z.string().optional().describe("Chapter tag name; includes its descendant tags"),
                mastery: z.enum(MASTERY_STATUSES).optional(),
                timeRange: z.enum(["all", "week", "month"]).optional(),
                gradeSemester: z.string().optional().describe("Grade/semester filter, e.g. 七年级上"),
                paperLevel: z.string().optional().describe("Paper group id"),
                questionTypes: z.array(z.string().refine((value) => value === "none" || isQuestionTypeKey(value))).max(20).optional().describe("Question type keys, including custom_<n>; 'none' matches unset types"),
                page: z.number().int().min(1).optional(),
                pageSize: z.number().int().min(1).max(1000).optional(),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await listQuestions(await targetUser(args), args)),
    );

    server.registerTool(
        "get_question",
        {
            title: "Get question",
            description: "Get one question from an owned or accepted shared notebook by CUID id or 6-character shortId, including question text, answer, analysis, mistake notes, tags, notebook and mastery status. Set includeImage=true to also return the original image data URL or URL. Returns JSON.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("Question CUID or shortId"),
                includeImage: z.boolean().optional().describe("Include originalImageUrl (may be large base64)"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => {
            const user = await targetUser(args);
            return jsonResult({
                question: await getQuestion(user.id, user.masteryThreshold, args),
            });
        },
    );

    server.registerTool(
        "add_question",
        {
            title: "Add question",
            description: "Add an error question to an owned or editable shared notebook. Provide questionText and/or originalImageUrl. knowledgePoints are tag names; unknown names are created under the notebook's tag set. Duplicate detection applies. If gradeSemester is omitted and the account uses AI grade recognition, one AI call counts against quota. Returns JSON with created or duplicate status.",
            inputSchema: {
                account: ACCOUNT_ARG,
                notebookId: z.string().optional().describe("Target notebook id; omit to use subjectName"),
                subjectName: z.string().optional().describe("Notebook name; creates it if missing when notebookId is omitted"),
                questionText: z.string().optional(),
                answerText: z.string().optional(),
                analysis: z.string().optional(),
                wrongAnswerText: z.string().optional(),
                mistakeAnalysis: z.string().optional(),
                mistakeStatus: z.enum(["not_attempted", "wrong_attempt", "unknown"]).optional(),
                knowledgePoints: z.array(z.string().trim().min(1)).max(100).optional(),
                gradeSemester: z.string().optional().describe("e.g. 七年级上; overrides the account grade rule"),
                recognizedGradeSemester: z.string().optional(),
                paperLevel: z.string().optional().describe("Paper group id"),
                difficultyStars: z.number().int().min(1).max(5).optional(),
                questionType: z.string().optional().describe("single_choice, multiple_choice, true_false, fill_blank, calculation, solution, reading, cloze, writing or other"),
                source: z.string().optional(),
                originalImageUrl: z.string().optional().describe("Image URL or data URL"),
                geogebraCommands: z.string().optional(),
                hasFigure: z.boolean().optional(),
                figureSvg: z.string().optional(),
                figureImage: z.string().optional().describe("Cropped figure as a PNG data URL; use with figureSource=image"),
                figureSource: z.enum(["svg", "image"]).optional().describe("Which figure to display: svg (AI redrawn, default) or image (original crop)"),
            },
        },
        async (args) => {
            const result = await addQuestion(await targetUser(args), args);
            if (!result.ok) {
                return toolError(JSON.stringify(result.error));
            }
            const { item, status } = result;
            return jsonResult({
                status,
                question: {
                    id: item.id,
                    shortId: item.shortId,
                    questionText: item.questionText,
                    subject: item.subject,
                    tags: item.tags.map((tag) => ({ id: tag.id, name: tag.name })),
                    ...(status === "duplicate" ? {
                        duplicate: true,
                        similarity: item.similarity,
                        mistakeRecorded: item.mistakeRecorded,
                    } : {}),
                },
            });
        },
    );

    server.registerTool(
        "list_tags",
        {
            title: "List knowledge tags",
            description: "List knowledge-point tags for a subject and tag set. flat=true (default) returns leaf tag names usable as add_question knowledgePoints; flat=false returns the tag tree. Use query to filter by name. Returns JSON.",
            inputSchema: {
                account: ACCOUNT_ARG,
                subject: z.string().min(1).describe("Subject key, e.g. math"),
                tagSet: z.string().optional().describe("Tag set, defaults to 'default'"),
                query: z.string().optional().describe("Filter by tag name substring"),
                flat: z.boolean().optional().describe("Leaf list (true, default) or tree (false)"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await listTags((await targetUser(args)).id, args)),
    );

    server.registerTool(
        "list_due_reviews",
        {
            title: "List due reviews",
            description: "List questions due for review today, based on answer history and the spaced-review schedule. Optionally filter by notebookId. Returns JSON with reviewStage and nextReviewAt.",
            inputSchema: {
                account: ACCOUNT_ARG,
                notebookId: z.string().optional(),
                page: z.number().int().min(1).optional(),
                pageSize: z.number().int().min(1).max(1000).optional(),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await listDueReviews((await targetUser(args)).id, args)),
    );

    server.registerTool(
        "get_weak_tags",
        {
            title: "Get weak knowledge points",
            description: "Rank weak knowledge points by unmastered question count and recent error rate. range: 7d/30d/6m/all over question creation time; optional notebookId and limit (default 10). Returns JSON.",
            inputSchema: {
                account: ACCOUNT_ARG,
                notebookId: z.string().optional(),
                range: z.enum(["7d", "30d", "6m", "all"]).optional().describe("Defaults to 30d"),
                limit: z.number().int().min(1).max(50).optional(),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getWeakTags((await targetUser(args)).id, args)),
    );

    server.registerTool(
        "record_practice_result",
        {
            title: "Record practice result",
            description: "Record one answer attempt for an error question or a stored practice question. The result updates the mastery probability and review schedule; source=review with result=correct marks the item mastered immediately. Provide errorItemId (CUID or 6-character shortId) or practiceQuestionId; question fields are filled from the stored practice question. Returns JSON practice record.",
            inputSchema: {
                account: ACCOUNT_ARG,
                errorItemId: z.string().optional().describe("Error question CUID or 6-character shortId; provide this or practiceQuestionId"),
                practiceQuestionId: z.string().optional().describe("Stored practice question id from generate_variant; its item, text, answer and difficulty are reused"),
                result: z.enum(PRACTICE_RESULTS as [string, ...string[]]).optional().describe("correct, wrong or not_attempted"),
                isCorrect: z.boolean().nullable().optional().describe("Legacy shortcut; ignored when result is provided"),
                subject: z.string().max(50).nullable().optional(),
                difficulty: z.string().max(20).nullable().optional(),
                questionText: z.string().max(20000).nullable().optional(),
                answerText: z.string().max(20000).nullable().optional(),
                analysis: z.string().max(50000).nullable().optional(),
                mistakeAnalysis: z.string().max(50000).nullable().optional(),
                figureSvg: z.string().max(MAX_FIGURE_SVG_LENGTH).nullable().optional().describe("Figure for this attempt; falls back to the stored practice question's figure"),
                source: z.enum(PRACTICE_SOURCES).optional().describe("practice (default), manual or review"),
                takenAt: z.string().datetime({ offset: true }).optional().describe("Attempt time with offset, e.g. 2026-11-22T10:00:00+08:00"),
            },
        },
        async (args) => jsonResult(await recordPracticeResult(await targetUser(args), args)),
    );

    server.registerTool(
        "generate_variant",
        {
            title: "Generate variant question",
            description: "Generate one variant (举一反三) question for an owned error question and store it as the latest practice. Waits synchronously for the result (no task id is returned) and consumes one practice AI quota; source=bank or source=bankVariant with bankId picks from the question bank first, and source=bank consumes no quota. A concurrent generate for the same item returns TASK_ALREADY_RUNNING. Returns JSON with the question, difficulty, source, generatedAt, practiceQuestionId and saved.",
            inputSchema: {
                account: ACCOUNT_ARG,
                errorItemId: z.string().trim().min(1).describe("Owned error question CUID or 6-character shortId"),
                language: z.enum(["zh", "en"]).optional(),
                difficulty: z.enum(DIFFICULTIES).optional().describe("Defaults to medium"),
                source: z.enum(["ai", "bank", "bankVariant"]).optional().describe("ai (default), bank or bankVariant"),
                bankId: z.string().trim().min(1).optional().describe("Question bank id for source=bank or bankVariant"),
            },
        },
        async (args) => jsonResult(await generateVariant(await targetUser(args), args)),
    );

    server.registerTool(
        "get_variant",
        {
            title: "Get latest variant question",
            description: "Read the latest generated variant question for an owned error question. Returns { practice: null } when nothing has been generated yet. Returns JSON.",
            inputSchema: {
                account: ACCOUNT_ARG,
                errorItemId: z.string().trim().min(1).describe("Owned error question CUID or 6-character shortId"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getVariant((await targetUser(args)).id, args)),
    );

    server.registerTool(
        "grade_answer",
        {
            title: "Grade answer",
            description: "Grade a student answer against a stored practice question (practiceQuestionId) or the latest variant of an error question (errorItemId), using AI. Consumes one grade AI quota. Returns JSON { correct, reason }.",
            inputSchema: {
                account: ACCOUNT_ARG,
                errorItemId: z.string().trim().min(1).optional().describe("Error question CUID or 6-character shortId; reads its latest generated variant"),
                practiceQuestionId: z.string().trim().min(1).optional().describe("Stored practice question id; takes precedence over errorItemId"),
                userAnswer: z.string().trim().min(1).max(5000).describe("Student answer to grade"),
                language: z.enum(["zh", "en"]).optional(),
            },
        },
        async (args) => jsonResult(await gradeAnswer(await targetUser(args), args)),
    );

    server.registerTool(
        "create_exam",
        {
            title: "Create exam paper",
            description: "Create an exam paper from owned notebooks by scope, tags, paper level, question types, item sources, last result or explicit question ids. mode=original copies source questions without AI quota; mode=generate (default) consumes one exam AI quota per paper and generates variants in the background. parallel=true creates A/B papers with disjoint questions. Returns JSON with papers, requestedCount and error codes NO_SOURCE_ITEMS / INVALID_SOURCE / INVALID_PAPER_LEVEL / DIFFICULTY_REQUIRED / AI quota codes / PARALLEL_B_QUOTA_EXCEEDED.",
            inputSchema: {
                account: ACCOUNT_ARG,
                subjectIds: z.array(z.string().min(1)).min(1).max(50).describe("Owned notebook ids"),
                tagNames: z.array(z.string().trim().min(1)).max(50).optional().describe("Knowledge tag names; all selected tags must match"),
                paperLevelIds: z.array(z.string().min(1)).max(20).optional().describe("Paper level group ids"),
                questionTypes: z.array(z.string()).max(20).optional().describe("Question type keys; 'none' matches unset types"),
                itemSources: z.array(z.string().trim().min(1).max(200)).max(100).optional().describe("Question source strings (e.g. 'Midterm Exam'); '__none__' matches questions without a source"),
                scope: z.enum(EXAM_SCOPES).default("unmastered").describe("Legacy scope: unmastered, mastered or all (ignored when masteryStatuses is provided)"),
                masteryStatuses: z.array(z.enum(MASTERY_STATUSES)).max(MASTERY_STATUSES.length).optional().describe("Notebook-aligned mastery statuses: new, reviewing, mastered (empty array means all)"),
                count: z.number().int().min(1).max(MAX_EXAM_QUESTIONS).default(10).describe("Requested question count; ignored when questionIds is provided"),
                pickRule: z.enum(EXAM_PICK_RULES).optional().describe("least_practiced (default) or random"),
                lastResult: z.enum(EXAM_LAST_RESULTS).optional().describe("any (default), correct or wrong by last attempt"),
                balanceByTag: z.boolean().optional().describe("Balance question count across selected tags"),
                difficulty: z.enum(DIFFICULTIES).optional().describe("Required for mode=generate"),
                mode: z.enum(EXAM_MODES).default("generate").describe("generate (AI variants, default) or original (source snapshots)"),
                title: z.string().trim().max(100).optional(),
                language: z.enum(["zh", "en"]).optional(),
                source: z.string().trim().min(1).max(50).optional().describe("Exam source key; defaults to error-items"),
                questionIds: z.array(z.string().trim().min(1)).min(1).max(MAX_EXAM_QUESTIONS).optional().describe("Explicit seqNo / 6-character shortId / CUID list in output order"),
                parallel: z.boolean().optional().describe("Create A/B papers with disjoint questions"),
            },
        },
        async (args) => jsonResult(await createExam(await targetUser(args), args)),
    );

    server.registerTool(
        "get_exam",
        {
            title: "Get exam paper",
            description: "Get one exam paper with its questions, source snapshots, scores, recorded attempts and graded progress (gradedCount / totalCount). Resumes interrupted background generation when the paper is still generating. Returns JSON.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("Exam paper id"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getExam((await targetUser(args)).id, args)),
    );

    server.registerTool(
        "record_exam_results",
        {
            title: "Record exam results",
            description: "Record one set of per-question results for an owned exam paper. Each result creates a practice record on the source error question and schedules mastery evaluation; a question may be recorded multiple times. result: correct, wrong, not_attempted or null (null skips). Returns JSON with affectedCount and affectedIds.",
            inputSchema: {
                account: ACCOUNT_ARG,
                paperId: z.string().min(1).describe("Owned exam paper id"),
                takenAt: z.string().datetime({ offset: true }).optional().describe("Attempt time with offset"),
                results: z.array(z.object({
                    questionId: z.string().min(1).describe("Exam question id from get_exam"),
                    result: z.enum(PRACTICE_RESULTS as ['correct', 'wrong', 'not_attempted']).nullable(),
                })).min(1).max(100),
            },
        },
        async (args) => jsonResult(await recordExamResultsForUser(await targetUser(args), args)),
    );

    server.registerTool(
        "list_review_candidates",
        {
            title: "List review candidates",
            description: "List questions due for review today, optionally filtered by notebook, knowledge tag and last attempt result. pageSize selects the question count. Returns JSON with reviewStage and nextReviewAt.",
            inputSchema: {
                account: ACCOUNT_ARG,
                notebookId: z.string().optional(),
                tag: z.string().trim().min(1).optional().describe("Exact knowledge tag name"),
                lastResult: z.enum(EXAM_LAST_RESULTS).optional().describe("any (default), correct or wrong by last attempt"),
                page: z.number().int().min(1).optional(),
                pageSize: z.number().int().min(1).max(1000).optional(),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await listDueReviews((await targetUser(args)).id, args)),
    );

    server.registerTool(
        "get_mastery_stats",
        {
            title: "Get mastery stats",
            description: "Get mastery distribution and weak knowledge points by notebook, grade semester, knowledge tag and creation time range. Returns totals (new/reviewing/mastered), subject and grade distributions, and ranked weak tags.",
            inputSchema: {
                account: ACCOUNT_ARG,
                notebookId: z.string().optional().describe("Owned notebook id"),
                gradeSemester: z.string().trim().min(1).optional().describe("Exact grade/semester, e.g. 七年级上"),
                tag: z.string().trim().min(1).optional().describe("Exact knowledge tag name"),
                range: z.enum(["7d", "30d", "6m", "all"]).optional().describe("Question creation time range; defaults to 30d"),
                limit: z.number().int().min(1).max(50).optional().describe("Weak tag limit; defaults to 10"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getMasteryStats((await targetUser(args)).id, args)),
    );

    server.registerTool(
        "add_questions_batch",
        {
            title: "Add questions in batch",
            description: "Add up to 100 error questions in one call. Each item reuses add_question validation, duplicate detection, tag creation and grade/quota rules; one item failing does not stop the others. notebookId or subjectName applies to every item. Returns JSON with total/created/duplicate/failed and per-index results (questionId, shortId or error code).",
            inputSchema: {
                account: ACCOUNT_ARG,
                notebookId: z.string().optional().describe("Target notebook id shared by all items"),
                subjectName: z.string().trim().max(100).optional().describe("Notebook name shared by all items; creates it if missing"),
                questions: z.array(z.object({
                    questionText: z.string().max(20000).optional(),
                    answerText: z.string().max(20000).optional(),
                    analysis: z.string().max(50000).optional(),
                    wrongAnswerText: z.string().max(20000).optional(),
                    mistakeAnalysis: z.string().max(50000).optional(),
                    mistakeStatus: z.enum(["not_attempted", "wrong_attempt", "unknown"]).optional(),
                    knowledgePoints: z.array(z.string().trim().min(1)).max(100).optional(),
                    gradeSemester: z.string().optional(),
                    recognizedGradeSemester: z.string().optional(),
                    paperLevel: z.string().max(MAX_PAPER_LEVEL_LENGTH).optional().describe("Paper group id"),
                    difficultyStars: z.number().int().min(1).max(5).optional(),
                    questionType: z.string().optional(),
                    source: z.string().trim().max(200).optional(),
                    originalImageUrl: z.string().max(20 * 1024 * 1024).optional().describe("Image URL or data URL"),
                    geogebraCommands: z.string().optional(),
                    hasFigure: z.boolean().optional(),
                    figureSvg: z.string().max(MAX_FIGURE_SVG_LENGTH).optional(),
                    figureImage: z.string().max(20 * 1024 * 1024).optional().describe("Cropped figure as a PNG data URL"),
                    figureSource: z.enum(["svg", "image"]).optional(),
                })).min(1).max(100),
            },
        },
        async (args) => jsonResult(await addQuestionsBatch(await targetUser(args), args)),
    );

    server.registerTool(
        "update_questions_batch",
        {
            title: "Update questions in batch",
            description: "Update up to 100 writable questions (owned notebooks or edit-role shared notebooks) by CUID or 6-character shortId. Fields: source, gradeSemester, paperLevel, knowledgePoints (null clears tags), questionType, difficultyStars, mistakeStatus, masteryLevel. At least one field is required. Each item is updated independently; returns JSON with total/updated/failed and per-id results including tags.",
            inputSchema: {
                account: ACCOUNT_ARG,
                ids: z.array(z.string().trim().min(1)).min(1).max(100).describe("CUID or 6-character shortId list"),
                source: z.string().trim().max(200).nullable().optional(),
                gradeSemester: z.string().trim().max(200).nullable().optional(),
                paperLevel: z.string().max(MAX_PAPER_LEVEL_LENGTH).nullable().optional().describe("Paper group id; null clears"),
                knowledgePoints: z.array(z.string().trim().min(1)).max(100).nullable().optional().describe("Tag names; replaces all current tags, null clears"),
                questionType: z.string().max(200).nullable().optional(),
                difficultyStars: z.number().int().min(1).max(5).nullable().optional(),
                mistakeStatus: z.enum(["not_attempted", "wrong_attempt", "unknown"]).nullable().optional(),
                masteryLevel: z.number().int().min(0).max(2).optional().describe("0 new, 1 reviewing, 2 mastered"),
            },
        },
        async (args) => jsonResult(await updateQuestionsBatch(await targetUser(args), args)),
    );

    server.registerTool(
        "delete_questions_batch",
        {
            title: "Delete questions in batch",
            description: "Delete up to 100 writable questions (owned notebooks or edit-role shared notebooks) by CUID or 6-character shortId in one call. Returns JSON with deleted count and failed ids (not found or not writable).",
            inputSchema: {
                account: ACCOUNT_ARG,
                ids: z.array(z.string().trim().min(1)).min(1).max(100),
            },
        },
        async (args) => jsonResult(await deleteQuestionsBatch(await targetUser(args), args)),
    );

    server.registerTool(
        "move_questions_batch",
        {
            title: "Move questions to notebook in batch",
            description: "Move up to 100 writable questions to another writable notebook by CUID or 6-character shortId. Knowledge tags are kept. Returns JSON with moved count and failed ids.",
            inputSchema: {
                account: ACCOUNT_ARG,
                ids: z.array(z.string().trim().min(1)).min(1).max(100),
                subjectId: z.string().trim().min(1).describe("Target notebook id with owner or edit role"),
            },
        },
        async (args) => jsonResult(await moveQuestionsBatch(await targetUser(args), args)),
    );

    server.registerTool(
        "create_import_task",
        {
            title: "Create question import task",
            description: "Create a background OCR/analysis import task from question text or an image data URL (jpeg/png/webp, up to 15MB). The task recognizes the question in the background and saves or waits for review according to the account setting; consume one analyze quota for images or one reanswer quota for text. Returns JSON with created flag and task id/status/result. Poll with get_import_task.",
            inputSchema: {
                account: ACCOUNT_ARG,
                clientRequestId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).optional().describe("Idempotency key; repeated submissions return the same task"),
                questionText: z.string().trim().min(1).max(20000).optional().describe("Question text; provide this or imageBase64"),
                imageBase64: z.string().max(15 * 1024 * 1024).optional().describe("data:image/(jpeg|png|webp);base64,... ; provide this or questionText"),
                language: z.enum(["zh", "en"]).optional(),
                notebookId: z.string().max(100).optional().describe("Target notebook id for the saved question"),
                referenceNotebookId: z.string().max(100).optional().describe("Notebook whose tags are used as candidates"),
                paperLevel: z.string().max(MAX_PAPER_LEVEL_LENGTH).optional().describe("Paper group id"),
                source: z.string().trim().max(200).optional(),
                mode: z.enum(["auto"]).optional().describe("auto saves without manual review"),
            },
        },
        async (args) => jsonResult(await createImportTaskForUser(await targetUser(args), args)),
    );

    server.registerTool(
        "get_import_task",
        {
            title: "Get import task",
            description: "Get an owned import task by id: status (analyzing/review/saving/saved/failed), recognized result, error code, attempts, duplicate flag, saved question ids and timings. Poll this after create_import_task. Returns JSON task detail; image content is omitted.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("Import task id returned by create_import_task"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getImportTaskForUser(await targetUser(args), args.id)),
    );

    server.registerTool(
        "retry_import_task",
        {
            title: "Retry import task",
            description: "Retry a failed import task. When a recognized result already exists only saving is retried (no AI quota); otherwise analysis runs again and consumes one analyze/reanswer quota. Returns JSON with the updated task, or a tool error when the task is not failed or not retryable.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("Failed import task id"),
            },
        },
        async (args) => jsonResult(await retryImportTaskForUser(await targetUser(args), args.id)),
    );

    server.registerTool(
        "analyze_question",
        {
            title: "Recognize a question with AI",
            description: "Recognize a question image (data URL, JPEG/PNG/WebP/GIF, up to 15MB) or text with AI, producing answer, analysis, knowledge points, difficulty and question type. An image consumes one analyze quota; text consumes one reanswer quota. notebookId selects candidate knowledge points. Returns JSON with source, quotaKind and question, or a taskId/status when async=true. Poll async tasks with get_background_task.",
            inputSchema: {
                account: ACCOUNT_ARG,
                imageBase64: z.string().max(MAX_AI_IMAGE_BASE64_LENGTH).optional().describe("data:image/(jpeg|png|webp|gif);base64,...; provide this or questionText"),
                mimeType: z.string().max(100).optional().describe("MIME type for raw base64 without a data URL prefix"),
                questionText: z.string().trim().min(1).max(100_000).optional().describe("Question text; provide this or imageBase64"),
                language: z.enum(["zh", "en"]).optional(),
                notebookId: z.string().max(100).optional().describe("Notebook whose tags are candidate knowledge points"),
                async: z.boolean().optional().describe("Return a background task id instead of waiting"),
            },
        },
        async (args) => jsonResult(await analyzeQuestionForMcp(await targetUser(args), args)),
    );

    server.registerTool(
        "reanswer_question",
        {
            title: "Regenerate answer and analysis",
            description: "Regenerate a saved question's answer and analysis with AI, optionally saving them. Accepts CUID or 6-character shortId. Consumes one reanswer quota. Returns JSON with errorItemId, shortId, answerText, analysis and saved, or a taskId/status when async=true.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("CUID or 6-character shortId"),
                language: z.enum(["zh", "en"]).optional(),
                save: z.boolean().optional().describe("Save regenerated answer and analysis; default true"),
                async: z.boolean().optional().describe("Return a background task id instead of waiting"),
            },
        },
        async (args) => jsonResult(await reanswerQuestionForMcp(await targetUser(args), args)),
    );

    server.registerTool(
        "retag_question",
        {
            title: "Regenerate knowledge tags",
            description: "Use AI to reselect knowledge points from the notebook tag set and rate difficulty and question type for one saved question. preview=true returns suggestions without saving. Consumes one retag quota. Returns JSON with tags, difficultyStars, questionType and saved.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("CUID or 6-character shortId"),
                preview: z.boolean().optional().describe("Only return suggested tags without saving"),
            },
        },
        async (args) => jsonResult(await retagQuestionForMcp(await targetUser(args), args)),
    );

    server.registerTool(
        "redraw_figure",
        {
            title: "Redraw question figure",
            description: "Use AI to redraw a question's figure as a sanitized SVG from its original image or an optional cropped data URL, saving the result. Consumes one figure quota. Returns JSON with hasFigure, figureSvg, figureImage and ids, or a taskId/status when async=true.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("CUID or 6-character shortId"),
                imageBase64: z.string().max(MAX_AI_IMAGE_BASE64_LENGTH).optional().describe("Optional cropped figure data URL; defaults to the stored original image"),
                async: z.boolean().optional().describe("Return a background task id instead of waiting"),
            },
        },
        async (args) => jsonResult(await redrawFigureForMcp(await targetUser(args), args)),
    );

    server.registerTool(
        "fix_latex",
        {
            title: "Fix LaTeX in a question",
            description: "Check question fields with KaTeX and let AI repair only the fields with issues, saving accepted repairs. Consumes one latex quota when issues exist. Returns JSON with issuesBefore, issuesAfter, fixedFields and updated.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("CUID or 6-character shortId"),
            },
        },
        async (args) => jsonResult(await fixLatexForMcp(await targetUser(args), args)),
    );

    server.registerTool(
        "generate_svg_animation",
        {
            title: "Generate SVG animation",
            description: "Generate a sanitized SVG animation explanation from the question, answer and analysis, saving it to the Chinese or English animation field. Consumes one animation quota. Returns JSON with language and svgAnimation, or a taskId/status when async=true.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("CUID or 6-character shortId"),
                language: z.enum(["zh", "en"]).optional().describe("Animation text language; default zh"),
                async: z.boolean().optional().describe("Return a background task id instead of waiting"),
            },
        },
        async (args) => jsonResult(await generateSvgAnimationForMcp(await targetUser(args), args)),
    );

    server.registerTool(
        "analyze_geogebra",
        {
            title: "Analyze for GeoGebra",
            description: "Check whether a math/physics question suits a GeoGebra animation and generate commands. Provide id to use a saved question and write commands back, or questionText/answerText/analysis directly. Consumes one geogebra quota. Returns JSON with suitable, commands and description.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).optional().describe("Owned question CUID or 6-character shortId"),
                questionText: z.string().trim().min(1).max(100_000).optional().describe("Question text when no id is given"),
                answerText: z.string().max(100_000).optional(),
                analysis: z.string().max(100_000).optional(),
                previousErrors: z.string().max(20_000).optional().describe("Previous GeoGebra errors to avoid"),
            },
        },
        async (args) => jsonResult(await analyzeGeogebraForMcp(await targetUser(args), args)),
    );

    server.registerTool(
        "split_questions",
        {
            title: "Split multi-question text or image",
            description: "Split multi-question text (by line ranges) or one multi-question image into independent questions with regions, material and flags. Consumes one split quota. Returns JSON with source and result, or a taskId/status when async=true.",
            inputSchema: {
                account: ACCOUNT_ARG,
                text: z.string().trim().min(1).max(200_000).optional().describe("Multi-question text; provide this or imageBase64"),
                imageBase64: z.string().max(MAX_AI_IMAGE_BASE64_LENGTH).optional().describe("Multi-question image data URL"),
                mimeType: z.string().max(100).optional(),
                language: z.enum(["zh", "en"]).optional(),
                async: z.boolean().optional().describe("Return a background task id instead of waiting"),
            },
        },
        async (args) => jsonResult(await splitQuestionsForMcp(await targetUser(args), args)),
    );

    server.registerTool(
        "get_background_task",
        {
            title: "Get async AI task",
            description: "Read an owned async AI task by id: status (running/succeeded/failed), progress, error, target and the structured result when succeeded. Poll this after any AI tool called with async=true.",
            inputSchema: {
                account: ACCOUNT_ARG,
                id: z.string().min(1).describe("Task id returned by an async AI tool"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getBackgroundTaskForMcp((await targetUser(args)).id, args)),
    );

    server.registerTool(
        "list_routable_accounts",
        {
            title: "List routable accounts",
            description: "List accounts this MCP key can write to: the default account from MCP_USER_EMAIL plus active accounts from MCP_ALLOWED_EMAILS. Use an account's email or unique username as the account argument of other tools. Returns JSON with defaultAccount, routingEnabled and accounts.",
            annotations: { readOnlyHint: true },
        },
        async () => jsonResult(await listRoutableAccounts(user, allowedEmails)),
    );

    return server;
}
