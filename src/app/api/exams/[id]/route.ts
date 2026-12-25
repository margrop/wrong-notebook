import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { runSerializedBatchTransaction } from "@/lib/db-write-queue";
import { notFound, validationError, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { cleanupOrphanMediaRefs, deleteEntityMediaRefs } from "@/lib/media/lifecycle";
import { generateExamPaper, isPaperGenerating, resolveQuestionMode } from "@/lib/exam/exam";
import type { ExamMode } from "@/lib/exam/exam";
import { FIGURE_ALIGNS, MAX_FIGURE_SCALE, MIN_FIGURE_SCALE, normalizeFigureAlign, normalizeFigureScale } from "@/lib/figure-scale";
import type { FigureAlign } from "@/lib/figure-scale";
import { MAX_CUSTOM_ANSWER_SPACE_PX, MIN_CUSTOM_ANSWER_SPACE_PX, normalizeCustomAnswerSpacePx } from "@/lib/exam/exam-answer-space";
import { MAX_PRINT_REGION_FRAGMENTS, serializePrintRegions } from "@/lib/exam/exam-regions";
import { MAX_EXAM_SCORE, MIN_EXAM_SCORE, normalizeExamScore } from "@/lib/exam/exam-score";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { parseSubQuestions, splitSubQuestions } from "@/lib/question/sub-questions";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { toClientMediaUrl } from "@/lib/media/persist";

const logger = createLogger('api:exams:id');

const updateFigureSchema = z.object({
    figureScale: z.number().int().min(MIN_FIGURE_SCALE).max(MAX_FIGURE_SCALE).optional(),
    figureAlign: z.enum(FIGURE_ALIGNS).optional(),
    figureSource: z.enum(['svg', 'image', 'upload', 'none']).optional(),
    // 题下留白手动值；null 表示恢复按全局留白档位
    answerSpacePx: z.number().int().min(MIN_CUSTOM_ANSWER_SPACE_PX).max(MAX_CUSTOM_ANSWER_SPACE_PX).nullable().optional(),
    questionId: z.string().min(1).optional(),
}).refine((data) => data.figureScale !== undefined || data.figureAlign !== undefined || data.figureSource !== undefined || data.answerSpacePx !== undefined, {
    message: "figureScale, figureAlign, figureSource or answerSpacePx is required",
});

/** 分值最多一位小数（如 2.5）；null 表示清空分值 */
const examScoreSchema = z.number()
    .min(MIN_EXAM_SCORE)
    .max(MAX_EXAM_SCORE)
    .refine((value) => Math.abs(value * 10 - Math.round(value * 10)) <= 1e-6, {
        message: "score allows at most one decimal place",
    });

const updateScoreSchema = z.object({
    // 单题分值；null 表示清空该题分值
    score: examScoreSchema.nullable().optional(),
    questionId: z.string().min(1).optional(),
}).refine((data) => data.score !== undefined, {
    message: "score is required",
});

/** 按题型分大题开关；与配图、分值更新互不影响 */
const updateGroupByTypeSchema = z.object({
    groupByType: z.boolean(),
}).strict();

/** 修改试卷名称；与其他更新分支互斥 */
const updateTitleSchema = z.object({
    title: z.string().trim().min(1).max(100),
}).strict();

/** 打印定位区域片段：页号从 1 开始，坐标归一化到 0～1 */
const printRegionFragmentSchema = z.object({
    page: z.number().int().min(1),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    w: z.number().positive().max(1),
    h: z.number().positive().max(1),
});

/** 批量保存每题打印区域与定位二维码位置；只改本卷题目，未命中的题静默跳过 */
const updatePrintRegionsSchema = z.object({
    printRegions: z.array(z.object({
        questionId: z.string().min(1).max(200),
        fragments: z.array(printRegionFragmentSchema).min(1).max(MAX_PRINT_REGION_FRAGMENTS),
        // 本题二维码在打印版面中的矩形；旧版客户端不带该字段时保留原值
        markers: z.array(printRegionFragmentSchema).max(MAX_PRINT_REGION_FRAGMENTS).optional(),
    })).min(1).max(2000),
}).strict();

/**
 * GET /api/exams/:id
 * 试卷详情，含每题内容、来源编号（按题目编号设置显示）与历次录入的结果
 */
export const GET = withUser(async (
    _req: Request,
    { user, params }: AuthenticatedContext & { params: Promise<{ id: string }> }
) => {
    const { id } = await params;

    try {
        const paper = await prisma.examPaper.findUnique({
            where: { id },
            include: {
                questions: {
                    orderBy: { order: 'asc' },
                    include: {
                        errorItem: { select: { id: true, shortId: true, seqNo: true, questionType: true, subQuestions: true, subject: { select: { name: true } } } },
                        practiceRecords: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, result: true, createdAt: true, subResults: true, score: true, mistakeAnalysis: true, wrongAnswerText: true } },
                        answerCrops: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, questionId: true, image: true, source: true } },
                    },
                },
                // 整页照片用于重新切图与人工框选；切图列表只带归属信息，图像随题目返回避免重复
                answerSheets: {
                    orderBy: { page: 'asc' },
                    include: {
                        crops: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, questionId: true, source: true } },
                    },
                },
            },
        });
        if (!paper || paper.userId !== user.id) {
            return notFound("Exam paper not found");
        }

        // 服务重启会中断后台生成，查看时自动续上
        if (paper.status === 'generating' && !isPaperGenerating(paper.id)) {
            void generateExamPaper(paper.id);
        }

        const { userId: _userId, questions, answerSheets, ...rest } = paper;
        return NextResponse.json({
            ...rest,
            ...(Array.isArray(answerSheets)
                ? {
                    answerSheets: answerSheets.map((sheet) => ({
                        ...sheet,
                        image: toClientMediaUrl(sheet.image) ?? sheet.image,
                    })),
                }
                : {}),
            questions: questions.map(({ errorItem, practiceRecords, answerCrops, ...question }) => ({
                ...question,
                ...(question.figureImage !== undefined ? { figureImage: toClientMediaUrl(question.figureImage) } : {}),
                ...(question.figureUploadImage !== undefined ? { figureUploadImage: toClientMediaUrl(question.figureUploadImage) } : {}),
                // 原题直出沿用错题已保存的小问边界；举一反三按生成题文字拆分
                subQuestions: resolveQuestionMode(question.mode, paper.mode as ExamMode) === 'original'
                    ? parseSubQuestions(errorItem?.subQuestions)
                    : splitSubQuestions(question.questionText, question.answerText),
                figureScale: normalizeFigureScale(question.figureScale),
                figureAlign: normalizeFigureAlign(question.figureAlign),
                answerSpacePx: normalizeCustomAnswerSpacePx(question.answerSpacePx),
                score: normalizeExamScore(question.score ?? null),
                questionType: normalizeQuestionType(question.questionType),
                errorItemQuestionType: normalizeQuestionType(errorItem?.questionType),
                notebookName: errorItem?.subject?.name ?? null,
                sourceSeqNo: errorItem?.seqNo ?? null,
                attempts: practiceRecords,
                answerCrops: Array.isArray(answerCrops)
                    ? answerCrops.map((crop) => ({
                        ...crop,
                        image: toClientMediaUrl(crop.image) ?? crop.image,
                    }))
                    : answerCrops,
            })),
        });
    } catch (error) {
        logger.error({ error }, 'Error fetching exam paper');
        return internalError("Failed to fetch exam paper", { error, scope: "api:exams" });
    }
});

/**
 * PATCH /api/exams/:id
 * 保存试卷配图显示与打印比例、位置及题下留白：指定 questionId 时只改单题，未指定时统一修改本卷全部题目。
 * 保存试卷题目分值：指定 questionId 时只改单题（score 为 null 时清空该题分值），未指定时统一设置本卷全部题目分值。
 */
export const PATCH = withUser(async (
    req: Request,
    { user, params }: AuthenticatedContext & { params: Promise<{ id: string }> }
) => {
    const { id } = await params;

    try {
        const body: unknown = await req.json().catch(() => ({}));

        // 修改试卷名称：请求体含 title 时走此分支（与其他分支互斥，多余字段视为非法）
        if (typeof body === 'object' && body !== null && 'title' in body) {
            const titleParsed = updateTitleSchema.safeParse(body);
            if (!titleParsed.success) {
                return validationError("Invalid exam paper update", titleParsed.error.issues);
            }
            const paper = await prisma.examPaper.findUnique({ where: { id }, select: { userId: true } });
            if (!paper || paper.userId !== user.id) {
                return notFound("Exam paper not found");
            }
            await prisma.examPaper.update({
                where: { id },
                data: { title: titleParsed.data.title },
            });
            return NextResponse.json({ title: titleParsed.data.title });
        }

        // 按题型分大题开关：请求体含 groupByType 时走此分支（与其他分支互斥，多余字段视为非法）
        if (typeof body === 'object' && body !== null && 'groupByType' in body) {
            const groupParsed = updateGroupByTypeSchema.safeParse(body);
            if (!groupParsed.success) {
                return validationError("Invalid exam paper update", groupParsed.error.issues);
            }
            const paper = await prisma.examPaper.findUnique({ where: { id }, select: { userId: true } });
            if (!paper || paper.userId !== user.id) {
                return notFound("Exam paper not found");
            }
            await prisma.examPaper.update({
                where: { id },
                data: { groupByType: groupParsed.data.groupByType },
            });
            return NextResponse.json({ groupByType: groupParsed.data.groupByType });
        }

        // 打印定位区域：请求体含 printRegions 时批量保存，与其他分支互斥
        if (typeof body === 'object' && body !== null && 'printRegions' in body) {
            const regionsParsed = updatePrintRegionsSchema.safeParse(body);
            if (!regionsParsed.success) {
                return validationError("Invalid exam paper update", regionsParsed.error.issues);
            }
            const paper = await prisma.examPaper.findUnique({ where: { id }, select: { userId: true } });
            if (!paper || paper.userId !== user.id) {
                return notFound("Exam paper not found");
            }
            const results = await runSerializedBatchTransaction(() =>
                regionsParsed.data.printRegions.map(({ questionId, fragments, markers }) =>
                    prisma.examQuestion.updateMany({
                        where: { id: questionId, paperId: id },
                        data: {
                            printRegions: serializePrintRegions(fragments),
                            ...(markers !== undefined ? { qrMarkers: serializePrintRegions(markers) } : {}),
                        },
                    }),
                ),
            );
            const updated = results.reduce((sum, { count }) => sum + (count > 0 ? 1 : 0), 0);
            return NextResponse.json({ updated });
        }

        // 分值设置与配图/留白设置互斥，先按分值 schema 尝试解析
        const scoreParsed = updateScoreSchema.safeParse(body);
        if (scoreParsed.success) {
            const paper = await prisma.examPaper.findUnique({ where: { id }, select: { userId: true } });
            if (!paper || paper.userId !== user.id) {
                return notFound("Exam paper not found");
            }

            const { score, questionId } = scoreParsed.data;
            const data = { score: normalizeExamScore(score) };
            if (questionId) {
                const { count } = await prisma.examQuestion.updateMany({
                    where: { id: questionId, paperId: id },
                    data,
                });
                if (count === 0) {
                    return notFound("Exam question not found");
                }
                return NextResponse.json({ questionId, score: data.score });
            }

            await prisma.examQuestion.updateMany({
                where: { paperId: id },
                data,
            });
            return NextResponse.json({ score: data.score });
        }

        const parsed = updateFigureSchema.safeParse(body);
        if (!parsed.success) {
            return validationError("Invalid exam paper update", parsed.error.issues);
        }

        const paper = await prisma.examPaper.findUnique({ where: { id }, select: { userId: true } });
        if (!paper || paper.userId !== user.id) {
            return notFound("Exam paper not found");
        }

        const { figureScale, figureAlign, figureSource, answerSpacePx, questionId } = parsed.data;
        const data: { figureScale?: number; figureAlign?: FigureAlign; figureSource?: 'svg' | 'image' | 'upload' | 'none'; answerSpacePx?: number | null } = {};
        if (figureScale !== undefined) data.figureScale = figureScale;
        if (figureAlign !== undefined) data.figureAlign = figureAlign;
        if (figureSource !== undefined) data.figureSource = figureSource;
        if (answerSpacePx !== undefined) data.answerSpacePx = answerSpacePx;

        if (questionId) {
            const { count } = await prisma.examQuestion.updateMany({
                where: { id: questionId, paperId: id },
                data,
            });
            if (count === 0) {
                return notFound("Exam question not found");
            }
            return NextResponse.json({ questionId, ...data });
        }

        await prisma.examQuestion.updateMany({
            where: { paperId: id },
            data,
        });
        return NextResponse.json(data);
    } catch (error) {
        logger.error({ error }, 'Error updating exam paper');
        return internalError("Failed to update exam paper", { error, scope: "api:exams" });
    }
});

export const PUT = PATCH;

/**
 * DELETE /api/exams/:id
 * 删除试卷；已录入的举一反三记录保留在原题历史中
 */
export const DELETE = withUser(async (
    _req: Request,
    { user, params }: AuthenticatedContext & { params: Promise<{ id: string }> }
) => {
    const { id } = await params;

    try {
        const paper = await prisma.examPaper.findUnique({
            where: { id },
            select: {
                userId: true,
                questions: { select: { id: true, figureImage: true, figureUploadImage: true } },
                answerSheets: {
                    select: {
                        id: true,
                        image: true,
                        crops: { select: { id: true, image: true } },
                    },
                },
            },
        });
        if (!paper || paper.userId !== user.id) {
            return notFound("Exam paper not found");
        }

        const questionIds = (paper.questions ?? []).map((q) => q.id);
        const sheetIds = (paper.answerSheets ?? []).map((s) => s.id);
        const cropIds = (paper.answerSheets ?? []).flatMap((s) => (s.crops ?? []).map((c) => c.id));
        const candidateRefs = [
            ...(paper.questions ?? []).flatMap((q) => [q.figureImage, q.figureUploadImage]),
            ...(paper.answerSheets ?? []).flatMap((s) => [s.image, ...(s.crops ?? []).map((c) => c.image)]),
        ];

        await prisma.examPaper.delete({ where: { id } });
        await Promise.all([
            deleteEntityMediaRefs("exam_question", questionIds),
            deleteEntityMediaRefs("exam_answer_sheet", sheetIds),
            deleteEntityMediaRefs("exam_answer_crop", cropIds),
        ]);
        await cleanupOrphanMediaRefs(candidateRefs);
        return NextResponse.json({ success: true });
    } catch (error) {
        logger.error({ error }, 'Error deleting exam paper');
        return internalError("Failed to delete exam paper", { error, scope: "api:exams" });
    }
});
