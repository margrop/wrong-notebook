import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest, validationError, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { DEFAULT_EXAM_PICK_RULE, EXAM_DIFFICULTIES, EXAM_LAST_RESULTS, EXAM_MODES, EXAM_PICK_RULES, EXAM_PRACTICE_STATUSES, EXAM_SCOPES, MAX_EXAM_QUESTIONS, createExamPaperFromSources, deriveScopeFromMasteryStatuses, summarizePaperModes } from "@/lib/exam/exam";
import { MASTERY_STATUSES } from "@/lib/mastery-status";
import type { CreateExamPaperFromSourcesArgs, ExamMode } from "@/lib/exam/exam";
import { splitParallelSources } from "@/lib/exam/exam-parallel";
import { PRACTICE_QUESTIONS_EXAM_SOURCE } from "@/lib/exam/exam-source-keys";
import { DEFAULT_EXAM_SOURCE, getExamSourceProvider } from "@/lib/exam/exam-sources";
import { parseQuestionIdEntries } from "@/lib/exam/exam-question-ids";
import { getAppTimeZone } from "@/lib/config";
import { formatDateTime } from "@/lib/date-time";
import { accessibleSubjectWhere } from "@/lib/notebook-access";
import { consumeAiQuota } from "@/lib/ai-quota";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { countBucket } from "@/lib/telemetry/schema";
import { recordEvent } from "@/lib/telemetry/server";

const logger = createLogger('api:exams');

/** 试卷列表默认每页条数；分页避免一次加载全部历史试卷与逐题统计 */
const DEFAULT_EXAM_LIST_PAGE_SIZE = 50;
const MAX_EXAM_LIST_PAGE_SIZE = 1000;

const listQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(1).max(MAX_EXAM_LIST_PAGE_SIZE).optional(),
    subjectId: z.string().trim().min(1).optional(),
});

const createSchema = z.object({
    subjectIds: z.array(z.string().min(1)).min(1).max(50),
    tagNames: z.array(z.string().trim().min(1)).max(50).optional(),
    paperLevelIds: z.array(z.string().min(1)).max(20).optional(),
    // 宽松：数组元素为字符串即可，未知题型 key 由 buildSourceWhere 忽略
    questionTypes: z.array(z.string()).max(20).optional(),
    /** 按错题/题库来源多选过滤（精确匹配，"__none__" 表示未设置来源） */
    itemSources: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
    /** 真题库按年级多选过滤（1–12） */
    grades: z.array(z.number().int().min(1).max(12)).max(12).optional(),
    scope: z.enum(EXAM_SCOPES).default('unmastered'),
    /** 按错题本复习状态多选过滤（new / reviewing / mastered）；传入时优先于 scope */
    masteryStatuses: z.array(z.enum(MASTERY_STATUSES)).max(MASTERY_STATUSES.length).optional(),
    count: z.number().int().min(1).max(MAX_EXAM_QUESTIONS),
    pickRule: z.enum(EXAM_PICK_RULES).default(DEFAULT_EXAM_PICK_RULE),
    lastResult: z.enum(EXAM_LAST_RESULTS).default('any'),
    practiceStatus: z.enum(EXAM_PRACTICE_STATUSES).default('all'),
    balanceByTag: z.boolean().default(false),
    difficulty: z.enum(EXAM_DIFFICULTIES).optional(),
    mode: z.enum(EXAM_MODES).default('generate'),
    title: z.string().trim().max(100).optional(),
    language: z.enum(['zh', 'en']).optional(),
    source: z.string().trim().min(1).max(50).optional(),
    /** 指定题号组卷：流水号、6 位短 ID 或 CUID，按输入顺序出题；提供时忽略范围与抽题规则 */
    questionIds: z.array(z.string().trim().min(1)).min(1).max(MAX_EXAM_QUESTIONS).optional(),
    /** 同时生成 A/B 平行卷（两卷题目互不重复） */
    parallel: z.boolean().default(false),
});

/**
 * GET /api/exams
 * 当前用户的试卷列表（按创建时间倒序，分页返回）
 */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const { searchParams } = new URL(req.url);
        const parsedQuery = listQuerySchema.safeParse({
            page: searchParams.get('page') ?? undefined,
            pageSize: searchParams.get('pageSize') ?? undefined,
            subjectId: searchParams.get('subjectId') ?? undefined,
        });
        if (!parsedQuery.success) {
            return badRequest('Invalid query parameters');
        }
        const page = parsedQuery.data.page ?? 1;
        const pageSize = parsedQuery.data.pageSize ?? DEFAULT_EXAM_LIST_PAGE_SIZE;
        const subjectId = parsedQuery.data.subjectId;
        const where = {
            userId: user.id,
            ...(subjectId ? { subjectIds: { contains: JSON.stringify(subjectId) } } : {}),
        };

        const [total, papers] = await Promise.all([
            prisma.examPaper.count({ where }),
            prisma.examPaper.findMany({
                where,
                orderBy: { createdAt: 'desc' },
                skip: (page - 1) * pageSize,
                take: pageSize,
                select: {
                id: true,
                title: true,
                status: true,
                scope: true,
                difficulty: true,
                mode: true,
                requestedCount: true,
                resultsRecordedAt: true,
                createdAt: true,
                    questions: { select: { status: true, mode: true, _count: { select: { practiceRecords: true } } } },
                },
            }),
        ]);

        return NextResponse.json({
            items: papers.map(({ questions, ...paper }) => {
                const modeSummary = summarizePaperModes(questions, paper.mode as ExamMode);
                return {
                    ...paper,
                    questionCount: questions.length,
                    readyCount: questions.filter((question) => question.status === 'ready').length,
                    // 只统计已生成题目中录入过结果的题数，与试卷详情的批改进度一致
                    gradedCount: questions.filter((question) => question.status === 'ready' && question._count.practiceRecords > 0).length,
                    originalCount: modeSummary.originalCount,
                    generateCount: modeSummary.generateCount,
                };
            }),
            total,
            page,
            pageSize,
            totalPages: Math.ceil(total / pageSize),
        });
    } catch (error) {
        logger.error({ error }, 'Error listing exam papers');
        return internalError("Failed to list exam papers", { error, scope: "api:exams" });
    }
});

/**
 * POST /api/exams
 * 按条件与抽题规则（默认优先练习较少的题目）抽取错题，创建试卷并在后台生成举一反三题目
 */
export const POST = withUser(async (req: Request, context: AuthenticatedContext) => {
    const response = await createExam(req, context);
    // 匿名埋点：组卷成功（按题数分桶）或服务端失败；参数错误等 4xx 不记
    if (response.status === 201) {
        const body = await response.clone().json().catch(() => null) as { questionCount?: number } | null;
        void recordEvent("exam_paper_generation", { ok: true, count: countBucket(body?.questionCount ?? 1) });
    } else if (response.status >= 500) {
        void recordEvent("exam_paper_generation", { ok: false, count: "1" });
    }
    return response;
});

async function createExam(req: Request, { user }: AuthenticatedContext): Promise<Response> {
    try {
        const parsed = createSchema.safeParse(await req.json());
        if (!parsed.success) {
            return validationError("Invalid exam options", parsed.error.issues);
        }
        const { subjectIds, tagNames, paperLevelIds, questionTypes, itemSources, grades, scope, masteryStatuses, count, pickRule, difficulty, language, lastResult, practiceStatus, balanceByTag } = parsed.data;
        const effectiveScope = masteryStatuses !== undefined ? deriveScopeFromMasteryStatuses(masteryStatuses) : scope;
        const parallel = parsed.data.parallel;
        // 指定题号模式：按题号数量出题，题数输入被忽略
        const idEntries = parsed.data.questionIds ? parseQuestionIdEntries(parsed.data.questionIds) : [];
        const requestedCount = idEntries.length > 0 ? idEntries.length : count;
        const source = parsed.data.source ?? DEFAULT_EXAM_SOURCE;
        // 变式题（提升页）默认直接出题，不重新调用 AI 生成
        const mode: ExamMode = source === PRACTICE_QUESTIONS_EXAM_SOURCE ? 'original' : parsed.data.mode;
        const provider = getExamSourceProvider(source);
        if (!provider) {
            return validationError("Unknown exam source", [{ code: 'invalid_source', path: ['source'], message: `Unknown exam source: ${source}` }]);
        }

        // 可选自有或已接受共享的错题本；共享成员可用其中的题目组卷
        const notebooks = await prisma.subject.findMany({
            where: { id: { in: subjectIds }, ...accessibleSubjectWhere(user.id) },
            select: { id: true, name: true, userId: true },
        });
        if (notebooks.length === 0) {
            return badRequest("NO_SOURCE_ITEMS");
        }
        // 共享错题本中的题由所有者创建，选题时需按共享归属一并取题
        const sharedSubjectIds = notebooks
            .filter((notebook) => typeof notebook.userId === 'string' && notebook.userId !== user.id)
            .map((notebook) => notebook.id);

        // 校验卷别分组属于当前用户或所选共享错题本的所有者
        if (paperLevelIds && paperLevelIds.length > 0) {
            const ownerIds = new Set<string>([user.id]);
            for (const notebook of notebooks) {
                if (typeof notebook.userId === 'string') ownerIds.add(notebook.userId);
            }
            const validGroups = await prisma.paperGroup.count({
                where: { id: { in: paperLevelIds }, userId: { in: [...ownerIds] } },
            });
            if (validGroups !== paperLevelIds.length) {
                return validationError("Invalid paperLevelIds", [{ code: 'invalid_paper_level', path: ['paperLevelIds'], message: 'Invalid paper level group' }]);
            }
        }

        // A/B 卷一次多取最多 2×count 道互不重复的源题
        const sources = await provider.select(user.id, {
            subjectIds: notebooks.map((notebook) => notebook.id),
            accessibleSubjectIds: sharedSubjectIds,
            tagNames,
            paperLevelIds,
            questionTypes,
            itemSources,
            grades,
            scope: effectiveScope,
            masteryStatuses,
            count: idEntries.length > 0 ? idEntries.length : parallel ? count * 2 : count,
            pickRule,
            requireQuestionText: mode === 'original',
            source,
            // 真题库按难度星级筛选在举一反三模式生效；变式题来源始终支持按变式难度筛选
            difficulty: (mode === 'generate' || source === PRACTICE_QUESTIONS_EXAM_SOURCE) ? difficulty : undefined,
            lastResult,
            practiceStatus,
            balanceByTag,
            questionIds: parsed.data.questionIds,
        });
        if (sources.length === 0) {
            return badRequest("NO_SOURCE_ITEMS");
        }

        const baseTitle = parsed.data.title
            || `${notebooks.map((notebook) => notebook.name).join('、')} ${formatDateTime(new Date(), 'yyyy-MM-dd HH:mm', getAppTimeZone())}`;

        const buildPaperArgs = (title: string, selectedSources: typeof sources): CreateExamPaperFromSourcesArgs => ({
            userId: user.id,
            mode,
            title,
            scope: effectiveScope,
            difficulty: difficulty ?? 'medium',
            requestedCount,
            subjectIdsJson: JSON.stringify(notebooks.map((notebook) => notebook.id)),
            tagNamesJson: tagNames && tagNames.length > 0 ? JSON.stringify(tagNames) : null,
            sourceKey: source,
            sources: selectedSources,
            language,
        });

        if (parallel) {
            const suffixA = language === 'en' ? ' (Paper A)' : '（A 卷）';
            const suffixB = language === 'en' ? ' (Paper B)' : '（B 卷）';
            const { paperA, paperB, warning } = splitParallelSources(sources, count);
            const papers = [];
            const bodyWarning = warning;
            let bodyError: string | undefined;

            if (mode === 'generate') {
                if (!difficulty) {
                    return validationError("Difficulty is required for generate mode", [{ code: 'required', path: ['difficulty'], message: 'Difficulty is required' }]);
                }
                // 举一反三模式：两卷分别消耗 AI 额度；B 卷额度不足时不创建并返回错误，A 卷保留
                const limitedA = await consumeAiQuota(user, 'exam');
                if (limitedA) return limitedA;
                const createdA = await createExamPaperFromSources({
                    ...buildPaperArgs(baseTitle + suffixA, paperA),
                    logLabel: 'Parallel exam paper A created',
                });
                papers.push({ id: createdA.id, title: createdA.title, questionCount: createdA._count.questions });
                const limitedB = await consumeAiQuota(user, 'exam');
                if (limitedB) {
                    // 第二卷额度不足：不创建 B 卷，A 卷保留
                    bodyError = 'PARALLEL_B_QUOTA_EXCEEDED';
                } else if (paperB.length > 0) {
                    const createdB = await createExamPaperFromSources({
                        ...buildPaperArgs(baseTitle + suffixB, paperB),
                        logLabel: 'Parallel exam paper B created',
                    });
                    papers.push({ id: createdB.id, title: createdB.title, questionCount: createdB._count.questions });
                }
            } else {
                // 原题直出：一次查询拿到 A、B 两卷所需的完整题目快照（在 createExamPaperFromSources 内按卷查询）
                const createdA = await createExamPaperFromSources({
                    ...buildPaperArgs(baseTitle + suffixA, paperA),
                    logLabel: 'Parallel exam paper A created',
                });
                papers.push({ id: createdA.id, title: createdA.title, questionCount: createdA._count.questions });
                if (paperB.length > 0) {
                    const createdB = await createExamPaperFromSources({
                        ...buildPaperArgs(baseTitle + suffixB, paperB),
                        logLabel: 'Parallel exam paper B created',
                    });
                    papers.push({ id: createdB.id, title: createdB.title, questionCount: createdB._count.questions });
                }
            }

            const first = papers[0];
            const body: Record<string, unknown> = {
                id: first.id,
                title: first.title,
                requestedCount,
                questionCount: first.questionCount,
                papers,
            };
            if (bodyWarning) body.warning = bodyWarning;
            if (bodyError) body.error = bodyError;
            return NextResponse.json(body, { status: 201 });
        }

        if (mode === 'original') {
            const paper = await createExamPaperFromSources({
                ...buildPaperArgs(baseTitle, sources),
                logLabel: 'Original exam paper created',
            });
            return NextResponse.json({
                id: paper.id,
                title: paper.title,
                requestedCount: paper.requestedCount,
                questionCount: paper._count.questions,
            }, { status: 201 });
        }

        // 举一反三模式（默认）：消耗 AI 额度并在后台生成新题
        if (!difficulty) {
            return validationError("Difficulty is required for generate mode", [{ code: 'required', path: ['difficulty'], message: 'Difficulty is required' }]);
        }
        const limited = await consumeAiQuota(user, 'exam');
        if (limited) return limited;

        const paper = await createExamPaperFromSources(buildPaperArgs(baseTitle, sources));
        return NextResponse.json({
            id: paper.id,
            title: paper.title,
            requestedCount: paper.requestedCount,
            questionCount: paper._count.questions,
        }, { status: 201 });
    } catch (error) {
        logger.error({ error }, 'Error creating exam paper');
        return internalError("Failed to create exam paper", { error, scope: "api:exams" });
    }
}
