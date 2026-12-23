import "server-only";

import { z } from "zod";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { MAX_SPLIT_LINES } from "@/lib/ai/question-split";
import { consumeAiQuota } from "@/lib/ai-quota";
import type { AiUsageKind } from "@/lib/ai-quota";
import {
    describeQuestion,
    findBackgroundTaskById,
    reserveBackgroundTask,
    runReservedTask,
    startBackgroundTask,
} from "@/lib/background-tasks";
import type { BackgroundTaskKind } from "@/lib/background-tasks";
import { serializeWrite } from "@/lib/db-write-queue";
import { countLatexIssues, findLatexIssuesByField, isAcceptableLatexFix, LATEX_FIELDS } from "@/lib/latex-check";
import type { LatexField } from "@/lib/latex-check";
import { canWriteNotebook, errorItemAccessSelect, resolveErrorItemRole } from "@/lib/notebook-access";
import { persistOptionalImageValue, resolveImageToDataUrl } from "@/lib/media/persist";
import { questionTextFingerprint } from "@/lib/question/question-fingerprint";
import type { ErrorItemAccessFields } from "@/lib/notebook-access";
import { resolveNotebookScope, SUBJECT_DISPLAY_NAMES } from "@/lib/notebook-scope";
import { getActiveCustomQuestionTypes } from "@/lib/question/custom-question-type-store";
import {
    analyzeQuestionForUser,
    analyzeQuestionTextForUser,
    parseImageDataUrl,
    splitQuestionsForUser,
} from "@/lib/question/question-analysis";
import { MAX_AI_IMAGE_BASE64_LENGTH } from "@/lib/schemas/ai";
import { previewRetagErrorItem, retagErrorItem } from "@/lib/tags/retag";
import { McpToolError, quotaRejectionError } from "./shared";

/** MCP 异步 AI 任务：返回任务编号，客户端用 get_background_task 轮询状态与结果 */
export interface McpAiTaskStart {
    taskId: string;
    status: 'running';
    kind: BackgroundTaskKind;
    target: string | null;
}

/** 校验错题本归属；MCP 工具传入的 notebookId 必须属于固定账号 */
async function assertNotebookOwned(userId: string, notebookId: string): Promise<void> {
    const notebook = await prisma.subject.findFirst({ where: { id: notebookId, userId }, select: { id: true } });
    if (!notebook) throw new McpToolError(`Notebook "${notebookId}" not found for this user`);
}

/** 校验错题写权限：共享错题本按错题本归属与当前用户角色判定，只读或被移除成员不得改写原题 */
function assertWritableItem(userId: string, item: ErrorItemAccessFields, id: string): void {
    if (!canWriteNotebook(resolveErrorItemRole(userId, item))) {
        throw new McpToolError(`Question "${id}" is not writable for this user`);
    }
}

/** 解析 data URL 或裸 Base64；未给出 MIME 时按 JPEG 处理 */
function parseMcpImage(imageBase64: string, mimeType?: string): { base64: string; mimeType: string } {
    const parsed = parseImageDataUrl(imageBase64, mimeType);
    return { base64: parsed.base64, mimeType: parsed.mimeType || mimeType || 'image/jpeg' };
}

/**
 * 同步执行 AI 操作：按 target 防重复并登记后台任务，额度不足时撤下预占、不调用 AI。
 * 路由与 MCP 共用同一 target 命名，Web 端正在执行时 MCP 返回 TASK_ALREADY_RUNNING。
 */
async function runMcpAiTask<T>(
    user: User,
    meta: { kind: BackgroundTaskKind; subject: string; target?: string },
    quotaKind: AiUsageKind,
    operation: () => Promise<T>,
): Promise<T> {
    const handle = meta.target
        ? reserveBackgroundTask({ userId: user.id, kind: meta.kind, subject: meta.subject, target: meta.target })
        : startBackgroundTask({ userId: user.id, kind: meta.kind, subject: meta.subject });
    if (!handle) throw new McpToolError('TASK_ALREADY_RUNNING: another AI task is already running for this question');
    const limited = await serializeWrite(() => consumeAiQuota(user, quotaKind));
    if (limited) {
        handle.cancel();
        throw await quotaRejectionError(limited);
    }
    return runReservedTask(handle, () => operation());
}

/** 在后台执行 AI 操作；结束时把结构化结果写入登记表，客户端可轮询取回 */
async function runDetachedAiTask<T>(handle: BackgroundTaskHandleLike, operation: () => Promise<T>): Promise<void> {
    try {
        const result = await operation();
        handle.succeed(result);
    } catch (error) {
        handle.fail(error);
    }
}

/** runDetachedAiTask 只需要句柄的 succeed/fail，避免依赖完整接口 */
interface BackgroundTaskHandleLike {
    succeed: (result?: unknown) => void;
    fail: (error: unknown) => void;
}

/** 启动异步 AI 任务：预占 target、扣额度后立即返回任务编号，操作在后台继续 */
async function startMcpAiTask<T>(
    user: User,
    meta: { kind: BackgroundTaskKind; subject: string; target?: string },
    quotaKind: AiUsageKind,
    operation: () => Promise<T>,
): Promise<McpAiTaskStart> {
    const handle = meta.target
        ? reserveBackgroundTask({ userId: user.id, kind: meta.kind, subject: meta.subject, target: meta.target })
        : startBackgroundTask({ userId: user.id, kind: meta.kind, subject: meta.subject });
    if (!handle) throw new McpToolError('TASK_ALREADY_RUNNING: another AI task is already running for this question');
    const limited = await serializeWrite(() => consumeAiQuota(user, quotaKind));
    if (limited) {
        handle.cancel();
        throw await quotaRejectionError(limited);
    }
    void runDetachedAiTask(handle, operation);
    return { taskId: handle.id, status: 'running', kind: meta.kind, target: handle.target };
}

const analyzeQuestionMcpSchema = z.object({
    imageBase64: z.string().min(1).max(MAX_AI_IMAGE_BASE64_LENGTH).optional(),
    mimeType: z.string().max(100).optional(),
    questionText: z.string().trim().min(1).max(100_000).optional(),
    language: z.enum(['zh', 'en']).optional(),
    notebookId: z.string().min(1).max(100).optional().describe('Notebook whose tags are candidate knowledge points'),
    async: z.boolean().optional(),
}).refine((value) => Boolean(value.imageBase64 || value.questionText), {
    message: 'imageBase64 or questionText is required',
    path: ['imageBase64'],
});

export type AnalyzeQuestionMcpInput = z.input<typeof analyzeQuestionMcpSchema>;

/**
 * 识别题目并生成答案/解析：图片消耗 analyze 额度，文字消耗 reanswer 额度。
 * 与 Web 端识别共用候选标签、年级规则与净化后的结果格式；async=true 时返回后台任务编号。
 */
export async function analyzeQuestionForMcp(user: User, input: AnalyzeQuestionMcpInput) {
    const parsed = analyzeQuestionMcpSchema.safeParse(input);
    if (!parsed.success) {
        throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid analyze request');
    }
    const { imageBase64, mimeType, questionText, language = 'zh', notebookId, async: isAsync } = parsed.data;
    if (notebookId) await assertNotebookOwned(user.id, notebookId);

    const source = imageBase64 ? 'image' : 'text';
    const quotaKind: AiUsageKind = imageBase64 ? 'analyze' : 'reanswer';
    const meta = {
        kind: imageBase64 ? 'analyze' as const : 'reanswer' as const,
        subject: describeQuestion({ questionText: questionText ?? null }),
    };
    const operation = imageBase64
        ? () => analyzeQuestionForUser({
            email: user.email,
            userId: user.id,
            imageBase64,
            mimeType: mimeType ?? parseMcpImage(imageBase64, mimeType).mimeType,
            language,
            subjectId: notebookId,
        })
        : () => analyzeQuestionTextForUser({ userId: user.id, questionText: questionText!, language, subjectId: notebookId });

    if (isAsync) return { ...(await startMcpAiTask(user, meta, quotaKind, operation)), source, quotaKind };
    return { source, quotaKind, question: await runMcpAiTask(user, meta, quotaKind, operation) };
}

const reanswerQuestionMcpSchema = z.object({
    id: z.string().min(1).describe('CUID or 6-character shortId'),
    language: z.enum(['zh', 'en']).optional(),
    save: z.boolean().optional().describe('Save the regenerated answer and analysis; default true'),
    async: z.boolean().optional(),
});

export type ReanswerQuestionMcpInput = z.input<typeof reanswerQuestionMcpSchema>;

/** 用 AI 重新生成一道已存错题的答案与解析；async=true 时返回后台任务编号 */
export async function reanswerQuestionForMcp(user: User, input: ReanswerQuestionMcpInput) {
    const parsed = reanswerQuestionMcpSchema.safeParse(input);
    if (!parsed.success) throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid reanswer request');
    const { id, language = 'zh', save = true, async: isAsync } = parsed.data;

    const item = await prisma.errorItem.findFirst({
        where: { OR: [{ id }, { shortId: id }] },
        select: {
            id: true,
            shortId: true,
            questionText: true,
            originalImageUrl: true,
            gradeSemester: true,
            questionType: true,
            tags: { select: { name: true } },
            userId: true,
            subjectId: true,
            subject: {
                select: {
                    userId: true,
                    name: true,
                    stage: true,
                    subjectKey: true,
                    shares: { where: { memberId: user.id, status: "active" }, select: { role: true }, take: 1 },
                },
            },
        },
    });
    if (!item) throw new McpToolError(`Question "${id}" not found`);
    assertWritableItem(user.id, item, id);
    if (!item.questionText?.trim()) throw new McpToolError('NO_QUESTION_TEXT');

    const scope = item.subject ? resolveNotebookScope(item.subject) : null;
    const subject = scope?.subject ? SUBJECT_DISPLAY_NAMES[scope.subject] : null;
    const resolvedOriginal = await resolveImageToDataUrl(item.originalImageUrl);
    const image = resolvedOriginal?.startsWith('data:') ? resolvedOriginal : undefined;
    const questionText = item.questionText;
    const meta = { kind: 'reanswer' as const, subject: describeQuestion(item), target: `error-item:${item.id}:reanswer` };
    const operation = async () => {
        const customQuestionTypes = await getActiveCustomQuestionTypes(user.id);
        const result = await (await getAIService({ userId: user.id, kind: 'reanswer' })).reanswerQuestion(
            questionText,
            language,
            subject,
            image,
            item.gradeSemester,
            undefined,
            { questionType: item.questionType, knowledgePoints: item.tags.map((tag) => tag.name), customQuestionTypes },
        );
        if (!result.answerText.trim() && !result.analysis.trim()) throw new McpToolError('EMPTY_ANSWER');
        if (save) {
            await prisma.errorItem.update({ where: { id: item.id }, data: { answerText: result.answerText, analysis: result.analysis } });
        }
        return { errorItemId: item.id, shortId: item.shortId, answerText: result.answerText, analysis: result.analysis, saved: save };
    };

    if (isAsync) return { ...(await startMcpAiTask(user, meta, 'reanswer', operation)), errorItemId: item.id, shortId: item.shortId };
    return runMcpAiTask(user, meta, 'reanswer', operation);
}

const retagQuestionMcpSchema = z.object({
    id: z.string().min(1).describe('CUID or 6-character shortId'),
    preview: z.boolean().optional().describe('Only return suggested tags without saving'),
});

export type RetagQuestionMcpInput = z.input<typeof retagQuestionMcpSchema>;

/** 用 AI 从当前知识点库重新选取知识点并评定难度/题型；preview=true 时只返回建议 */
export async function retagQuestionForMcp(user: User, input: RetagQuestionMcpInput) {
    const parsed = retagQuestionMcpSchema.safeParse(input);
    if (!parsed.success) throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid retag request');
    const { id, preview = false } = parsed.data;

    const item = await prisma.errorItem.findFirst({
        where: { OR: [{ id }, { shortId: id }] },
        select: { ...errorItemAccessSelect(user.id), id: true, shortId: true, questionText: true },
    });
    if (!item) throw new McpToolError(`Question "${id}" not found`);
    assertWritableItem(user.id, item, id);

    const result = await runMcpAiTask(
        user,
        { kind: 'retag', subject: describeQuestion(item), target: `error-item:${item.id}:retag` },
        'retag',
        () => preview ? previewRetagErrorItem(item.id, user.id) : retagErrorItem(item.id, user.id),
    );
    return { ...result, shortId: item.shortId, saved: !preview };
}

const redrawFigureMcpSchema = z.object({
    id: z.string().min(1).describe('CUID or 6-character shortId'),
    imageBase64: z.string().min(1).max(MAX_AI_IMAGE_BASE64_LENGTH).optional().describe('Optional cropped figure data URL; defaults to the stored original image'),
    async: z.boolean().optional(),
});

export type RedrawFigureMcpInput = z.input<typeof redrawFigureMcpSchema>;

/** 用原题图片让 AI 重绘 SVG 配图并保存；async=true 时返回后台任务编号 */
export async function redrawFigureForMcp(user: User, input: RedrawFigureMcpInput) {
    const parsed = redrawFigureMcpSchema.safeParse(input);
    if (!parsed.success) throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid figure request');
    const { id, imageBase64, async: isAsync } = parsed.data;

    const item = await prisma.errorItem.findFirst({
        where: { OR: [{ id }, { shortId: id }] },
        select: { ...errorItemAccessSelect(user.id), id: true, shortId: true, questionText: true, originalImageUrl: true },
    });
    if (!item) throw new McpToolError(`Question "${id}" not found`);
    assertWritableItem(user.id, item, id);

    const resolvedOriginal = imageBase64 ? null : await resolveImageToDataUrl(item.originalImageUrl);
    const sourceImage = imageBase64 ?? (resolvedOriginal?.startsWith('data:') ? resolvedOriginal : null);
    if (!sourceImage) throw new McpToolError('NO_ORIGINAL_IMAGE');
    const image = parseMcpImage(sourceImage);
    const meta = { kind: 'figure' as const, subject: describeQuestion(item), target: `error-item:${item.id}:figure` };
    const operation = async () => {
        const figure = await (await getAIService({ userId: user.id, kind: 'figure' })).generateFigureSvg(image.base64, image.mimeType, item.questionText);
        const persistedFigureImage = figure.hasFigure && figure.figureImage
            ? await persistOptionalImageValue(figure.figureImage)
            : undefined;
        await prisma.errorItem.update({
            where: { id: item.id },
            data: figure.hasFigure
                ? {
                    hasFigure: true,
                    figureSvg: figure.figureSvg,
                    ...(persistedFigureImage ? { figureImage: persistedFigureImage } : {}),
                }
                : {
                    hasFigure: false,
                    figureSvg: null,
                    figureImage: null,
                    figureSource: 'svg',
                },
        });
        return {
            errorItemId: item.id,
            shortId: item.shortId,
            hasFigure: figure.hasFigure,
            figureSvg: figure.figureSvg,
            figureImage: figure.figureImage ?? null,
        };
    };

    if (isAsync) return { ...(await startMcpAiTask(user, meta, 'figure', operation)), errorItemId: item.id, shortId: item.shortId };
    return runMcpAiTask(user, meta, 'figure', operation);
}

const fixLatexMcpSchema = z.object({
    id: z.string().min(1).describe('CUID or 6-character shortId'),
});

export type FixLatexMcpInput = z.input<typeof fixLatexMcpSchema>;

/** 用 KaTeX 检查题目各字段的 LaTeX，只把有问题的字段交给 AI 修复并保存 */
export async function fixLatexForMcp(user: User, input: FixLatexMcpInput) {
    const parsed = fixLatexMcpSchema.safeParse(input);
    if (!parsed.success) throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid LaTeX fix request');

    const item = await prisma.errorItem.findFirst({
        where: { OR: [{ id: parsed.data.id }, { shortId: parsed.data.id }] },
        select: {
            ...errorItemAccessSelect(user.id),
            id: true,
            shortId: true,
            questionText: true,
            ocrText: true,
            answerText: true,
            analysis: true,
            wrongAnswerText: true,
            mistakeAnalysis: true,
        },
    });
    if (!item) throw new McpToolError(`Question "${parsed.data.id}" not found`);
    assertWritableItem(user.id, item, parsed.data.id);

    const issuesBefore = findLatexIssuesByField(item);
    const totalBefore = countLatexIssues(issuesBefore);
    if (totalBefore === 0) {
        return { errorItemId: item.id, shortId: item.shortId, issuesBefore: 0, issuesAfter: 0, fixedFields: [], updated: {} };
    }

    const latexInput: Partial<Record<LatexField, { text: string; issues: string[] }>> = {};
    for (const field of Object.keys(issuesBefore) as LatexField[]) {
        latexInput[field] = {
            text: item[field] || '',
            issues: issuesBefore[field]!.map((issue) => `${issue.snippet}：${issue.message}`),
        };
    }

    const updated = await runMcpAiTask(
        user,
        { kind: 'fix_latex', subject: describeQuestion(item), target: `error-item:${item.id}:fix-latex` },
        'latex',
        async () => {
            const fixed = await (await getAIService({ userId: user.id, kind: 'latex' })).fixLatex(latexInput);
            const accepted: Partial<Record<LatexField, string>> = {};
            for (const field of Object.keys(latexInput) as LatexField[]) {
                const candidate = fixed[field];
                if (candidate && isAcceptableLatexFix(latexInput[field]!.text, candidate)) accepted[field] = candidate;
            }
            if (Object.keys(accepted).length > 0) {
                const fingerprint = accepted.questionText !== undefined
                    ? questionTextFingerprint(accepted.questionText, item.ocrText) : null;
                await prisma.errorItem.update({
                    where: { id: item.id },
                    data: {
                        ...accepted,
                        ...(fingerprint
                            ? { normalizedHash: fingerprint.normalizedHash, normalizedLength: fingerprint.normalizedLength }
                            : accepted.questionText !== undefined ? { normalizedHash: null, normalizedLength: null } : {}),
                    },
                });
            }
            return accepted;
        },
    );

    const issuesAfter = countLatexIssues(findLatexIssuesByField(
        Object.fromEntries(LATEX_FIELDS.map((field) => [field, updated[field] ?? item[field]])) as Partial<Record<LatexField, string | null>>,
    ));
    return { errorItemId: item.id, shortId: item.shortId, issuesBefore: totalBefore, issuesAfter, fixedFields: Object.keys(updated), updated };
}

const svgAnimationMcpSchema = z.object({
    id: z.string().min(1).describe('CUID or 6-character shortId'),
    language: z.enum(['zh', 'en']).optional(),
    async: z.boolean().optional(),
});

export type SvgAnimationMcpInput = z.input<typeof svgAnimationMcpSchema>;

/** 生成 SVG 动画讲解并保存到指定语言字段；async=true 时返回后台任务编号 */
export async function generateSvgAnimationForMcp(user: User, input: SvgAnimationMcpInput) {
    const parsed = svgAnimationMcpSchema.safeParse(input);
    if (!parsed.success) throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid animation request');
    const { id, language = 'zh', async: isAsync } = parsed.data;

    const item = await prisma.errorItem.findFirst({
        where: { OR: [{ id }, { shortId: id }] },
        select: {
            ...errorItemAccessSelect(user.id),
            id: true,
            shortId: true,
            questionText: true,
            answerText: true,
            analysis: true,
            figureSvg: true,
        },
    });
    if (!item) throw new McpToolError(`Question "${id}" not found`);
    assertWritableItem(user.id, item, id);
    if (!item.questionText?.trim()) throw new McpToolError('NO_QUESTION_TEXT');

    const field = language === 'en' ? 'svgAnimationEn' : 'svgAnimation';
    const meta = { kind: 'svg_animation' as const, subject: describeQuestion(item), target: `error-item:${item.id}:svg-animation:${language}` };
    const operation = async () => {
        const svg = await (await getAIService({ userId: user.id, kind: 'animation' })).generateSvgAnimation(
            item.questionText!,
            item.answerText || '',
            item.analysis || '',
            item.figureSvg,
            language,
        );
        if (!svg) throw new McpToolError('NO_VALID_ANIMATION');
        await prisma.errorItem.update({ where: { id: item.id }, data: { [field]: svg } });
        return { errorItemId: item.id, shortId: item.shortId, language, svgAnimation: svg };
    };

    if (isAsync) return { ...(await startMcpAiTask(user, meta, 'animation', operation)), errorItemId: item.id, shortId: item.shortId, language };
    return runMcpAiTask(user, meta, 'animation', operation);
}

const geogebraMcpSchema = z.object({
    id: z.string().min(1).optional().describe('Owned question id; defaults to its text, answer and analysis'),
    questionText: z.string().trim().min(1).max(100_000).optional(),
    answerText: z.string().max(100_000).optional(),
    analysis: z.string().max(100_000).optional(),
    previousErrors: z.string().max(20_000).optional(),
}).refine((value) => Boolean(value.id || value.questionText), {
    message: 'id or questionText is required',
    path: ['id'],
});

export type GeogebraMcpInput = z.input<typeof geogebraMcpSchema>;

/** 判断题目是否适合 GeoGebra 并生成演示命令；有 id 时把命令写回该错题 */
export async function analyzeGeogebraForMcp(user: User, input: GeogebraMcpInput) {
    const parsed = geogebraMcpSchema.safeParse(input);
    if (!parsed.success) throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid GeoGebra request');
    const { id, questionText, answerText, analysis, previousErrors } = parsed.data;

    let item: {
        id: string; shortId: string | null; questionText: string | null; answerText: string | null; analysis: string | null;
        userId: string; subjectId: string | null;
        subject: { userId: string; name: string; shares: { role: string }[] } | null;
    } | null = null;
    if (id) {
        item = await prisma.errorItem.findFirst({
            where: { OR: [{ id }, { shortId: id }] },
            select: {
                id: true,
                shortId: true,
                questionText: true,
                answerText: true,
                analysis: true,
                userId: true,
                subjectId: true,
                subject: {
                    select: {
                        userId: true,
                        name: true,
                        shares: { where: { memberId: user.id, status: "active" }, select: { role: true }, take: 1 },
                    },
                },
            },
        });
        if (!item) throw new McpToolError(`Question "${id}" not found`);
        assertWritableItem(user.id, item, id);
        const subjectName = item.subject?.name || '';
        const isMathRelated = subjectName.includes('数学') || subjectName.toLowerCase().includes('math')
            || subjectName.includes('物理') || subjectName.toLowerCase().includes('physics');
        if (!isMathRelated) return { suitable: false, commands: [], description: '仅数学和物理题目支持 GeoGebra 动态演示' };
    }

    const targetText = questionText || item?.questionText || '';
    if (!targetText.trim()) throw new McpToolError('NO_QUESTION_TEXT');
    const meta = item
        ? { kind: 'geogebra' as const, subject: describeQuestion(item), target: `error-item:${item.id}:geogebra` }
        : { kind: 'geogebra' as const, subject: describeQuestion({ questionText: targetText }) };

    return runMcpAiTask(user, meta, 'geogebra', async () => {
        const result = await (await getAIService({ userId: user.id, kind: 'geogebra' })).analyzeForGeogebra(
            targetText,
            answerText || item?.answerText || '',
            analysis || item?.analysis || '',
            previousErrors,
        );
        if (item && result.suitable && result.commands.length > 0) {
            await prisma.errorItem.update({ where: { id: item.id }, data: { geogebraCommands: JSON.stringify(result.commands) } });
        }
        return { ...result, ...(item ? { errorItemId: item.id, shortId: item.shortId } : {}) };
    });
}

const splitQuestionsMcpSchema = z.object({
    text: z.string().trim().min(1).max(200_000).optional().describe('Multi-question text; split by line ranges'),
    imageBase64: z.string().min(1).max(MAX_AI_IMAGE_BASE64_LENGTH).optional().describe('Multi-question image data URL'),
    mimeType: z.string().max(100).optional(),
    language: z.enum(['zh', 'en']).optional(),
    async: z.boolean().optional(),
}).refine((value) => Boolean(value.text || value.imageBase64), {
    message: 'text or imageBase64 is required',
    path: ['text'],
});

export type SplitQuestionsMcpInput = z.input<typeof splitQuestionsMcpSchema>;

/** 把多题文字或一张多题图片分成独立题目；图片分题返回区域坐标，async=true 时返回后台任务编号 */
export async function splitQuestionsForMcp(user: User, input: SplitQuestionsMcpInput) {
    const parsed = splitQuestionsMcpSchema.safeParse(input);
    if (!parsed.success) throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid split request');
    const { text, imageBase64, mimeType, language = 'zh', async: isAsync } = parsed.data;

    const splitInput = text
        ? { kind: 'text' as const, lines: text.split(/\r?\n/).filter((line) => line.trim().length > 0), language }
        : (() => {
            const image = parseMcpImage(imageBase64!, mimeType);
            return { kind: 'image' as const, imageBase64: image.base64, mimeType: image.mimeType, language };
        })();
    if (splitInput.kind === 'text' && splitInput.lines.length > MAX_SPLIT_LINES) {
        throw new McpToolError(`Too many text lines: at most ${MAX_SPLIT_LINES}`);
    }

    const meta = { kind: 'split' as const, subject: describeQuestion({ questionText: text ?? null }) };
    const operation = () => splitQuestionsForUser(user.id, splitInput);
    if (isAsync) return { ...(await startMcpAiTask(user, meta, 'split', operation)), source: splitInput.kind };
    return { source: splitInput.kind, result: await runMcpAiTask(user, meta, 'split', operation) };
}

const backgroundTaskMcpSchema = z.object({
    id: z.string().min(1).describe('Task id returned by an async AI tool'),
});

export type BackgroundTaskMcpInput = z.input<typeof backgroundTaskMcpSchema>;

/** 查询本账号的异步 AI 任务：进行中/成功/失败状态、错误与成功结果 */
export async function getBackgroundTaskForMcp(userId: string, input: BackgroundTaskMcpInput) {
    const parsed = backgroundTaskMcpSchema.safeParse(input);
    if (!parsed.success) throw new McpToolError(parsed.error.issues[0]?.message ?? 'Invalid background task request');
    const task = findBackgroundTaskById(userId, parsed.data.id);
    if (!task) throw new McpToolError(`Background task "${parsed.data.id}" not found`);
    return task;
}
