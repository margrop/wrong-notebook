import "server-only";

import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { getAppVersion } from "@/lib/app-version";
import type { User } from "@prisma/client";
import {
    NOTEBOOK_STAGES,
    NOTEBOOK_SUBJECTS,
} from "@/lib/notebook-scope";
import { MASTERY_STATUSES } from "@/lib/mastery-status";
import { PRACTICE_RESULTS } from "@/lib/mastery";
import { isQuestionTypeKey } from "@/lib/question/question-type";
import { MAX_FIGURE_SVG_LENGTH } from "@/lib/figure-svg";
import {
    addQuestion,
    createExam,
    createNotebook,
    generateVariant,
    getExam,
    getMasteryStats,
    getQuestion,
    getVariant,
    getWeakTags,
    gradeAnswer,
    listDueReviews,
    listNotebooks,
    listQuestions,
    listTags,
    recordExamResultsForUser,
    recordPracticeResult,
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

/**
 * 为固定账号创建 MCP 服务器并注册全部工具。
 * 每次 HTTP 请求创建独立实例（无状态 Streamable HTTP），不跨请求保存会话状态。
 */
export function createMcpServer(user: User): McpServer {
    const server = new McpServer({
        name: "wrong-notebook",
        version: getAppVersion(),
    });

    server.registerTool(
        "list_notebooks",
        {
            title: "List notebooks",
            description: "List the user's wrong-notebooks (错题本) with stage, subject and question count. Returns JSON.",
            annotations: { readOnlyHint: true },
        },
        async () => jsonResult({ notebooks: await listNotebooks(user.id) }),
    );

    server.registerTool(
        "create_notebook",
        {
            title: "Create notebook",
            description: "Create a wrong-notebook for a school stage and subject. stage: primary/junior_high/senior_high/university. Primary allows math/english/chinese/science; other stages allow math/english/chinese/science/physics/chemistry/biology/history/geography/politics. Returns JSON.",
            inputSchema: {
                name: z.string().trim().min(1).describe("Notebook display name, unique per user"),
                stage: z.enum(NOTEBOOK_STAGES),
                subjectKey: z.enum(NOTEBOOK_SUBJECTS),
                tagSet: z.string().optional().describe("Knowledge tag set, defaults to 'default'"),
            },
        },
        async (args) => jsonResult({
            notebook: await createNotebook(user, args),
        }),
    );

    server.registerTool(
        "list_questions",
        {
            title: "List / search questions",
            description: "List error questions with filters and pagination. Use notebookId, query text, tag name, mastery status, time range, grade semester, paper level or question types. Returns compact cards as JSON with masteryStatus.",
            inputSchema: {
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
        async (args) => jsonResult(await listQuestions(user, args)),
    );

    server.registerTool(
        "get_question",
        {
            title: "Get question",
            description: "Get one question by CUID id or 6-character shortId, including question text, answer, analysis, mistake notes, tags, notebook and mastery status. Set includeImage=true to also return the original image data URL or URL. Returns JSON.",
            inputSchema: {
                id: z.string().min(1).describe("Question CUID or shortId"),
                includeImage: z.boolean().optional().describe("Include originalImageUrl (may be large base64)"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult({
            question: await getQuestion(user.id, user.masteryThreshold, args),
        }),
    );

    server.registerTool(
        "add_question",
        {
            title: "Add question",
            description: "Add an error question to a notebook. Provide questionText and/or originalImageUrl. knowledgePoints are tag names; unknown names are created under the notebook's tag set. Duplicate detection applies. If gradeSemester is omitted and the account uses AI grade recognition, one AI call counts against quota. Returns JSON with created or duplicate status.",
            inputSchema: {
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
            const result = await addQuestion(user, args);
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
                subject: z.string().min(1).describe("Subject key, e.g. math"),
                tagSet: z.string().optional().describe("Tag set, defaults to 'default'"),
                query: z.string().optional().describe("Filter by tag name substring"),
                flat: z.boolean().optional().describe("Leaf list (true, default) or tree (false)"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await listTags(user.id, args)),
    );

    server.registerTool(
        "list_due_reviews",
        {
            title: "List due reviews",
            description: "List questions due for review today, based on answer history and the spaced-review schedule. Optionally filter by notebookId. Returns JSON with reviewStage and nextReviewAt.",
            inputSchema: {
                notebookId: z.string().optional(),
                page: z.number().int().min(1).optional(),
                pageSize: z.number().int().min(1).max(1000).optional(),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await listDueReviews(user.id, args)),
    );

    server.registerTool(
        "get_weak_tags",
        {
            title: "Get weak knowledge points",
            description: "Rank weak knowledge points by unmastered question count and recent error rate. range: 7d/30d/6m/all over question creation time; optional notebookId and limit (default 10). Returns JSON.",
            inputSchema: {
                notebookId: z.string().optional(),
                range: z.enum(["7d", "30d", "6m", "all"]).optional().describe("Defaults to 30d"),
                limit: z.number().int().min(1).max(50).optional(),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getWeakTags(user.id, args)),
    );

    server.registerTool(
        "record_practice_result",
        {
            title: "Record practice result",
            description: "Record one answer attempt for an error question or a stored practice question. The result updates the mastery probability and review schedule; source=review with result=correct marks the item mastered immediately. Provide errorItemId (CUID or 6-character shortId) or practiceQuestionId; question fields are filled from the stored practice question. Returns JSON practice record.",
            inputSchema: {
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
        async (args) => jsonResult(await recordPracticeResult(user, args)),
    );

    server.registerTool(
        "generate_variant",
        {
            title: "Generate variant question",
            description: "Generate one variant (举一反三) question for an owned error question and store it as the latest practice. Waits synchronously for the result (no task id is returned) and consumes one practice AI quota; source=bank or source=bankVariant with bankId picks from the question bank first, and source=bank consumes no quota. A concurrent generate for the same item returns TASK_ALREADY_RUNNING. Returns JSON with the question, difficulty, source, generatedAt, practiceQuestionId and saved.",
            inputSchema: {
                errorItemId: z.string().trim().min(1).describe("Owned error question CUID or 6-character shortId"),
                language: z.enum(["zh", "en"]).optional(),
                difficulty: z.enum(DIFFICULTIES).optional().describe("Defaults to medium"),
                source: z.enum(["ai", "bank", "bankVariant"]).optional().describe("ai (default), bank or bankVariant"),
                bankId: z.string().trim().min(1).optional().describe("Question bank id for source=bank or bankVariant"),
            },
        },
        async (args) => jsonResult(await generateVariant(user, args)),
    );

    server.registerTool(
        "get_variant",
        {
            title: "Get latest variant question",
            description: "Read the latest generated variant question for an owned error question. Returns { practice: null } when nothing has been generated yet. Returns JSON.",
            inputSchema: {
                errorItemId: z.string().trim().min(1).describe("Owned error question CUID or 6-character shortId"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getVariant(user.id, args)),
    );

    server.registerTool(
        "grade_answer",
        {
            title: "Grade answer",
            description: "Grade a student answer against a stored practice question (practiceQuestionId) or the latest variant of an error question (errorItemId), using AI. Consumes one grade AI quota. Returns JSON { correct, reason }.",
            inputSchema: {
                errorItemId: z.string().trim().min(1).optional().describe("Error question CUID or 6-character shortId; reads its latest generated variant"),
                practiceQuestionId: z.string().trim().min(1).optional().describe("Stored practice question id; takes precedence over errorItemId"),
                userAnswer: z.string().trim().min(1).max(5000).describe("Student answer to grade"),
                language: z.enum(["zh", "en"]).optional(),
            },
        },
        async (args) => jsonResult(await gradeAnswer(user, args)),
    );

    server.registerTool(
        "create_exam",
        {
            title: "Create exam paper",
            description: "Create an exam paper from owned notebooks by scope, tags, paper level, question types, last result or explicit question ids. mode=original copies source questions without AI quota; mode=generate (default) consumes one exam AI quota per paper and generates variants in the background. parallel=true creates A/B papers with disjoint questions. Returns JSON with papers, requestedCount and error codes NO_SOURCE_ITEMS / INVALID_SOURCE / INVALID_PAPER_LEVEL / DIFFICULTY_REQUIRED / AI quota codes / PARALLEL_B_QUOTA_EXCEEDED.",
            inputSchema: {
                subjectIds: z.array(z.string().min(1)).min(1).max(50).describe("Owned notebook ids"),
                tagNames: z.array(z.string().trim().min(1)).max(50).optional().describe("Knowledge tag names; all selected tags must match"),
                paperLevelIds: z.array(z.string().min(1)).max(20).optional().describe("Paper level group ids"),
                questionTypes: z.array(z.string()).max(20).optional().describe("Question type keys; 'none' matches unset types"),
                scope: z.enum(EXAM_SCOPES).default("unmastered").describe("unmastered, mastered or all"),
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
        async (args) => jsonResult(await createExam(user, args)),
    );

    server.registerTool(
        "get_exam",
        {
            title: "Get exam paper",
            description: "Get one exam paper with its questions, source snapshots, scores, recorded attempts and graded progress (gradedCount / totalCount). Resumes interrupted background generation when the paper is still generating. Returns JSON.",
            inputSchema: {
                id: z.string().min(1).describe("Exam paper id"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getExam(user.id, args)),
    );

    server.registerTool(
        "record_exam_results",
        {
            title: "Record exam results",
            description: "Record one set of per-question results for an owned exam paper. Each result creates a practice record on the source error question and schedules mastery evaluation; a question may be recorded multiple times. result: correct, wrong, not_attempted or null (null skips). Returns JSON with affectedCount and affectedIds.",
            inputSchema: {
                paperId: z.string().min(1).describe("Owned exam paper id"),
                takenAt: z.string().datetime({ offset: true }).optional().describe("Attempt time with offset"),
                results: z.array(z.object({
                    questionId: z.string().min(1).describe("Exam question id from get_exam"),
                    result: z.enum(PRACTICE_RESULTS as ['correct', 'wrong', 'not_attempted']).nullable(),
                })).min(1).max(100),
            },
        },
        async (args) => jsonResult(await recordExamResultsForUser(user, args)),
    );

    server.registerTool(
        "list_review_candidates",
        {
            title: "List review candidates",
            description: "List questions due for review today, optionally filtered by notebook, knowledge tag and last attempt result. pageSize selects the question count. Returns JSON with reviewStage and nextReviewAt.",
            inputSchema: {
                notebookId: z.string().optional(),
                tag: z.string().trim().min(1).optional().describe("Exact knowledge tag name"),
                lastResult: z.enum(EXAM_LAST_RESULTS).optional().describe("any (default), correct or wrong by last attempt"),
                page: z.number().int().min(1).optional(),
                pageSize: z.number().int().min(1).max(1000).optional(),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await listDueReviews(user.id, args)),
    );

    server.registerTool(
        "get_mastery_stats",
        {
            title: "Get mastery stats",
            description: "Get mastery distribution and weak knowledge points by notebook, grade semester, knowledge tag and creation time range. Returns totals (new/reviewing/mastered), subject and grade distributions, and ranked weak tags.",
            inputSchema: {
                notebookId: z.string().optional().describe("Owned notebook id"),
                gradeSemester: z.string().trim().min(1).optional().describe("Exact grade/semester, e.g. 七年级上"),
                tag: z.string().trim().min(1).optional().describe("Exact knowledge tag name"),
                range: z.enum(["7d", "30d", "6m", "all"]).optional().describe("Question creation time range; defaults to 30d"),
                limit: z.number().int().min(1).max(50).optional().describe("Weak tag limit; defaults to 10"),
            },
            annotations: { readOnlyHint: true },
        },
        async (args) => jsonResult(await getMasteryStats(user.id, args)),
    );

    return server;
}
