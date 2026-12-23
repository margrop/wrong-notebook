import { z } from "zod";
import { MIN_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/constants/pagination";
import { isValidFigureAlign, isValidFigureScale } from "@/lib/figure-scale";
import { MAX_SUB_QUESTIONS, SubQuestionSchema } from "@/lib/question/sub-questions";
import { MAX_GEOGEBRA_COMMANDS_LENGTH } from "@/lib/question/input-limits";

/** 单题标签数量与单个标签长度上限（与批量更新一致） */
export const MAX_ERROR_ITEM_TAGS = 50;
export const MAX_ERROR_ITEM_TAG_LENGTH = 200;
/** 字符串形式的标签 JSON 原始长度上限，避免超大载荷进入解析 */
export const MAX_ERROR_ITEM_TAGS_JSON_LENGTH = 12_000;
/** 题目正文与答案长度上限（与入库校验一致） */
export const MAX_ERROR_ITEM_TEXT_LENGTH = 20_000;
export const MAX_ERROR_ITEM_ANALYSIS_LENGTH = 50_000;

/** 标签名列表：数组形式与字符串 JSON 解析后共用同一上限 */
export const errorItemTagListSchema = z.array(
    z.string().trim().min(1).max(MAX_ERROR_ITEM_TAG_LENGTH),
).max(MAX_ERROR_ITEM_TAGS);

/** PUT /api/error-items/:id 请求体（所有字段可选，前端按需发送） */
export const updateErrorItemSchema = z.object({
    knowledgePoints: z.union([
        errorItemTagListSchema,
        z.string().max(MAX_ERROR_ITEM_TAGS_JSON_LENGTH),
    ]).nullable().optional(),
    gradeSemester: z.string().nullable().optional(),
    paperLevel: z.string().nullable().optional(),
    questionText: z.string().max(MAX_ERROR_ITEM_TEXT_LENGTH).optional(),
    answerText: z.string().max(MAX_ERROR_ITEM_TEXT_LENGTH).optional(),
    analysis: z.string().max(MAX_ERROR_ITEM_ANALYSIS_LENGTH).optional(),
    subjectId: z.string().optional(),
    wrongAnswerText: z.string().max(MAX_ERROR_ITEM_TEXT_LENGTH).nullable().optional(),
    mistakeAnalysis: z.string().max(MAX_ERROR_ITEM_ANALYSIS_LENGTH).nullable().optional(),
    mistakeStatus: z.string().nullable().optional(),
    geogebraCommands: z.string().max(MAX_GEOGEBRA_COMMANDS_LENGTH).nullable().optional(),
    difficultyStars: z.number().int().min(1).max(5).nullable().optional(),
    questionType: z.string().max(200).nullable().optional(),
    source: z.string().trim().max(200).nullable().optional(),
    figureScale: z.number().optional().refine(
        (value) => value === undefined || isValidFigureScale(value),
        { message: "figureScale must be an integer from 10 to 200" },
    ),
    figureAlign: z.string().optional().refine(
        (value) => value === undefined || isValidFigureAlign(value),
        { message: "figureAlign must be left, center, or right" },
    ),
    figureSource: z.enum(["svg", "image", "upload"]).optional(),
    /** 允许显式清空配图字段，不接受通过通用更新接口写入未清洗的配图数据 */
    hasFigure: z.boolean().optional(),
    figureSvg: z.null().optional(),
    figureImage: z.null().optional(),
    figureUploadImage: z.null().optional(),
    /** 并发编辑保护：客户端读取时的 updatedAt；服务端已更新则返回 409 */
    expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
    /** 人工修正后的小问列表；null 表示恢复为整题（旧单问题目） */
    subQuestions: z.union([
        z.array(SubQuestionSchema).max(MAX_SUB_QUESTIONS),
        z.string(),
        z.null(),
    ]).optional(),
});

/** PATCH /api/error-items/:id/notes 请求体 */
export const updateNotesSchema = z.object({
    userNotes: z.string().nullable(),
});

/** POST /api/error-items/batch-delete 请求体 */
export const batchDeleteSchema = z.object({
    ids: z.array(z.string().min(1)).min(1).max(100),
});

/** POST /api/error-items/batch-move 请求体 */
export const batchMoveSchema = z.object({
    ids: z.array(z.string().min(1)).min(1).max(100),
    subjectId: z.string().min(1),
});

/** POST /api/error-items/batch-update 请求体：至少修改来源、年级学期、卷等级、知识点标签或掌握状态之一 */
export const batchUpdateSchema = z.object({
    ids: z.array(z.string().min(1)).min(1).max(100),
    source: z.string().trim().max(200).nullable().optional(),
    gradeSemester: z.string().trim().max(200).nullable().optional(),
    paperLevel: z.string().trim().min(1).max(200).nullable().optional(),
    /** 知识点标签名；传入时替换所选错题的全部标签，空数组表示清空 */
    knowledgePoints: z.array(z.string().trim().min(1).max(200)).max(50).nullable().optional(),
    /** 手动批量修改复习状态：待复习 / 复习中 / 已掌握 */
    masteryStatus: z.enum(["new", "reviewing", "mastered"]).optional(),
}).refine(
    (value) =>
        value.source !== undefined ||
        value.gradeSemester !== undefined ||
        value.paperLevel !== undefined ||
        value.knowledgePoints !== undefined ||
        value.masteryStatus !== undefined,
    { message: "source, gradeSemester, paperLevel, knowledgePoints or masteryStatus is required" },
);

/** POST /api/error-items/:id/geogebra 请求体（所有字段可选，后端从 DB fallback） */
export const geogebraAnalyzeSchema = z.object({
    questionText: z.string().optional(),
    answerText: z.string().optional(),
    previousErrors: z.string().optional(),
});

/** POST /api/error-items/:id/reanswer 请求体 */
export const reanswerSchema = z.object({
    language: z.enum(["zh", "en"]).optional(),
});

/** POST /api/error-items/:id/retag 请求体 */
export const retagSchema = z.object({
    preview: z.boolean().optional(),
});

/** POST /api/error-items/:id/svg-animation 请求体 */
export const svgAnimationSchema = z.object({
    language: z.enum(["zh", "en"]).optional(),
});

/** 分页查询参数中的 page/pageSize（用于校验查询字符串） */
export const paginationQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(MIN_PAGE_SIZE).max(MAX_PAGE_SIZE).default(18),
});
