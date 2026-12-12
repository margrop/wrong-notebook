import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { notFound, validationError, internalError, badRequest } from "@/lib/api-errors";
import { readJsonBody, RequestBodyTooLargeError } from "@/lib/request-body";
import { createLogger } from "@/lib/logger";
import { MAX_QR_MODULE_COUNT, MIN_QR_MODULE_COUNT, serializeQrAnchors } from "@/lib/exam/exam-answer-crop";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { persistImageValue } from "@/lib/media/persist";

const logger = createLogger('api:exams:answer-sheets');

/** 整页照片压缩后的 JPEG data URI；上限保证一次上传与试卷详情响应体积可控 */
const MAX_SHEET_IMAGE_CHARS = 6_000_000;
const MAX_CROP_IMAGE_CHARS = 1_500_000;
/** 原始 JSON 体积上限：在解析前拒绝超大载荷，避免 500 张切图累积到数百 MB */
const MAX_ANSWER_SHEET_BODY_BYTES = 25 * 1024 * 1024;
const MAX_SHEETS_PER_PAPER = 200;
/** 单页切图数量与单卷题数（MAX_EXAM_QUESTIONS=50）匹配，避免单请求无限膨胀 */
const MAX_CROPS_PER_SHEET = 100;
const MAX_ANCHORS_PER_SHEET = 500;
const MAX_PHOTO_SIDE = 10_000;

const imageDataUriSchema = (maxChars: number) => z.string()
    .min(1)
    .max(maxChars)
    .refine((value) => /^data:image\/(jpeg|jpg|png|webp);base64,/.test(value), {
        message: "image must be a base64 image data URI",
    });

/** 二维码四角为照片归一化坐标（0～1） */
const photoPointSchema = z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
}).strict();

const qrAnchorSchema = z.object({
    questionId: z.string().min(1).max(200),
    corners: z.object({
        topLeft: photoPointSchema,
        topRight: photoPointSchema,
        bottomRight: photoPointSchema,
        bottomLeft: photoPointSchema,
    }).strict(),
    // jsQR 返回的二维码版本换算出的数据区模块数
    moduleCount: z.number().int().min(MIN_QR_MODULE_COUNT).max(MAX_QR_MODULE_COUNT),
}).strict();

const answerCropSchema = z.object({
    questionId: z.string().min(1).max(200),
    image: imageDataUriSchema(MAX_CROP_IMAGE_CHARS),
    source: z.enum(['qr', 'manual']),
}).strict();

/** 上传一页作答照片：照片、二维码锚点与按二维码配准切出的作答区域 */
const createSheetSchema = z.object({
    page: z.number().int().min(1).max(MAX_SHEETS_PER_PAPER),
    image: imageDataUriSchema(MAX_SHEET_IMAGE_CHARS),
    width: z.number().int().min(1).max(MAX_PHOTO_SIDE),
    height: z.number().int().min(1).max(MAX_PHOTO_SIDE),
    anchors: z.array(qrAnchorSchema).max(MAX_ANCHORS_PER_SHEET).optional(),
    crops: z.array(answerCropSchema).max(MAX_CROPS_PER_SHEET),
}).strict();

/** 人工修正某页的作答区域：按题目覆盖已有切图 */
const updateCropsSchema = z.object({
    sheetId: z.string().min(1).max(200),
    crops: z.array(answerCropSchema).min(1).max(MAX_CROPS_PER_SHEET),
}).strict();

const deleteSheetSchema = z.object({
    sheetId: z.string().min(1).max(200),
}).strict();

/** 校验锚点与切图的题目都属于本卷；不存在的题目直接拒绝 */
async function validateQuestionIds(paperId: string, ids: string[]): Promise<boolean> {
    if (ids.length === 0) return true;
    const unique = [...new Set(ids)];
    const found = await prisma.examQuestion.findMany({
        where: { paperId, id: { in: unique } },
        select: { id: true },
    });
    return found.length === unique.length;
}

const sheetSelect = {
    id: true,
    page: true,
    width: true,
    height: true,
    createdAt: true,
    crops: { select: { id: true, questionId: true, source: true } },
} as const;

// 上传整页时会级联删除旧切图。相同题目、相同存储内容沿用原标识和时间，
// 防止仅更换照片页或重复框选就触发全页重判。外置媒体引用本身含内容哈希。
function reuseCrop<T extends { questionId: string; image: string }>(
    crop: T, previous: { questionId: string; image: string; id: string; createdAt: Date; aiReview: string | null }[],
) {
    const same = previous.find(old => old.questionId === crop.questionId && old.image === crop.image);
    return same ? { ...crop, id: same.id, createdAt: same.createdAt, aiReview: same.aiReview } : crop;
}

const cropIdentity = { id: true, questionId: true, image: true, createdAt: true, aiReview: true } as const;

/**
 * POST /api/exams/:id/answer-sheets
 * 上传一页作答照片：同一页已有照片时替换（连同切图），写入二维码锚点与切出的作答区域。
 */
export const POST = withUser(async (
    req: Request,
    { user, params }: AuthenticatedContext & { params: Promise<{ id: string }> }
) => {
    const { id } = await params;
    try {
        let rawBody: unknown;
        try {
            rawBody = await readJsonBody(req, MAX_ANSWER_SHEET_BODY_BYTES);
        } catch (error) {
            if (error instanceof RequestBodyTooLargeError) return badRequest("ANSWER_SHEET_BODY_TOO_LARGE");
            throw error;
        }
        const parsed = createSheetSchema.safeParse(rawBody);
        if (!parsed.success) {
            return validationError("Invalid exam answer sheet", parsed.error.issues);
        }

        const paper = await prisma.examPaper.findUnique({ where: { id }, select: { userId: true } });
        if (!paper || paper.userId !== user.id) {
            return notFound("Exam paper not found");
        }

        const ids = [...parsed.data.crops.map((crop) => crop.questionId), ...(parsed.data.anchors ?? []).map((anchor) => anchor.questionId)];
        if (!(await validateQuestionIds(id, ids))) {
            return validationError("Invalid exam answer sheet", [{ code: 'question_not_found', path: ['crops'], message: 'Answer crop or anchor question does not belong to this paper' }]);
        }

        // 事务外完成整页照片与切图持久化（存档压缩 + 可选 S3 上传）
        const [persistedSheetImage, persistedCrops] = await Promise.all([
            persistImageValue(parsed.data.image),
            Promise.all(parsed.data.crops.map(async (crop) => ({
                questionId: crop.questionId,
                image: await persistImageValue(crop.image),
                source: crop.source,
            }))),
        ]);

        const sheet = await prisma.$transaction(async (tx) => {
            const previous = await tx.examAnswerCrop.findMany({
                where: { sheet: { paperId: id, page: parsed.data.page } }, select: cropIdentity,
            });
            await tx.examAnswerSheet.deleteMany({ where: { paperId: id, page: parsed.data.page } });
            return tx.examAnswerSheet.create({
                data: {
                    paperId: id,
                    userId: user.id,
                    page: parsed.data.page,
                    image: persistedSheetImage,
                    width: parsed.data.width,
                    height: parsed.data.height,
                    anchors: serializeQrAnchors(parsed.data.anchors ?? []),
                    crops: { create: persistedCrops.map(crop => reuseCrop(crop, previous)) },
                },
                select: sheetSelect,
            });
        });

        return NextResponse.json({ sheet }, { status: 201 });
    } catch (error) {
        logger.error({ error }, 'Error uploading exam answer sheet');
        return internalError("Failed to upload exam answer sheet", { error, scope: "api:exams" });
    }
});

/**
 * PATCH /api/exams/:id/answer-sheets
 * 人工修正某页的作答区域：按题目覆盖已有切图，来源记为 manual。
 */
export const PATCH = withUser(async (
    req: Request,
    { user, params }: AuthenticatedContext & { params: Promise<{ id: string }> }
) => {
    const { id } = await params;
    try {
        let rawBody: unknown;
        try {
            rawBody = await readJsonBody(req, MAX_ANSWER_SHEET_BODY_BYTES);
        } catch (error) {
            if (error instanceof RequestBodyTooLargeError) return badRequest("ANSWER_SHEET_BODY_TOO_LARGE");
            throw error;
        }
        const parsed = updateCropsSchema.safeParse(rawBody);
        if (!parsed.success) {
            return validationError("Invalid exam answer sheet update", parsed.error.issues);
        }

        const sheet = await prisma.examAnswerSheet.findUnique({
            where: { id: parsed.data.sheetId },
            select: { id: true, paperId: true, paper: { select: { userId: true } } },
        });
        if (!sheet || sheet.paperId !== id || sheet.paper.userId !== user.id) {
            return notFound("Exam answer sheet not found");
        }

        if (!(await validateQuestionIds(id, parsed.data.crops.map((crop) => crop.questionId)))) {
            return validationError("Invalid exam answer sheet update", [{ code: 'question_not_found', path: ['crops'], message: 'Answer crop question does not belong to this paper' }]);
        }

        const persistedCrops = await Promise.all(parsed.data.crops.map(async (crop) => ({
            sheetId: sheet.id,
            questionId: crop.questionId,
            image: await persistImageValue(crop.image),
            source: crop.source,
        })));

        const crops = await prisma.$transaction(async (tx) => {
            const where = { sheetId: sheet.id, questionId: { in: parsed.data.crops.map(crop => crop.questionId) } };
            const previous = await tx.examAnswerCrop.findMany({ where, select: cropIdentity });
            await tx.examAnswerCrop.deleteMany({ where });
            await tx.examAnswerCrop.createMany({
                data: persistedCrops.map(crop => reuseCrop(crop, previous)),
            });
            return tx.examAnswerCrop.findMany({
                where: { sheetId: sheet.id },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                select: { id: true, questionId: true, source: true },
            });
        });

        return NextResponse.json({ crops });
    } catch (error) {
        logger.error({ error }, 'Error updating exam answer sheet');
        return internalError("Failed to update exam answer sheet", { error, scope: "api:exams" });
    }
});

/**
 * DELETE /api/exams/:id/answer-sheets?sheetId=...
 * 删除一页作答照片；按题目切出的作答区域一并删除。
 */
export const DELETE = withUser(async (
    req: Request,
    { user, params }: AuthenticatedContext & { params: Promise<{ id: string }> }
) => {
    const { id } = await params;
    try {
        const parsed = deleteSheetSchema.safeParse({ sheetId: new URL(req.url).searchParams.get('sheetId') });
        if (!parsed.success) {
            return validationError("Invalid exam answer sheet deletion", parsed.error.issues);
        }

        const sheet = await prisma.examAnswerSheet.findUnique({
            where: { id: parsed.data.sheetId },
            select: { id: true, paperId: true, paper: { select: { userId: true } } },
        });
        if (!sheet || sheet.paperId !== id || sheet.paper.userId !== user.id) {
            return notFound("Exam answer sheet not found");
        }

        await prisma.examAnswerSheet.delete({ where: { id: sheet.id } });
        return NextResponse.json({ deleted: true });
    } catch (error) {
        logger.error({ error }, 'Error deleting exam answer sheet');
        return internalError("Failed to delete exam answer sheet", { error, scope: "api:exams" });
    }
});
