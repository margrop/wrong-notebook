import "server-only";

/**
 * 保存一道题目为错题的领域逻辑：校验卷别、补充年级识别、判重与写入。
 * 「添加错题」接口和识别导入任务共用，保证两条路径的验证、判重与年级/卷别规则一致。
 * 本模块不依赖 HTTP 层，返回 SaveQuestionResult；HTTP 适配见 question-save-response.ts。
 */
import type { Prisma, User } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { prepareImportGrade } from "@/lib/import/import-question-grade";
import { needsQuestionGradeRecognition } from "@/lib/question/question-grade";
import type { QuestionSaveFailure } from "@/lib/question/question-save-failure";
import { classifyQuestionSaveError } from "@/lib/question/question-save-failure";
import { createLogger } from "@/lib/logger";
import { resolveOrCreateTags, inferTagScope } from "@/lib/tags/tag-resolver";
import { normalizeMistakeStatusForSave } from "@/lib/question/mistake-status";
import { generateUniqueShortId } from "@/lib/short-id/short-id";
import { allocateSeqNo } from "@/lib/seq-no/seq-no";
import { resolveNotebookForSubject } from "@/lib/notebook-resolver";
import { canWriteNotebook, getNotebookRole } from "@/lib/notebook-access";
import { scheduleMasteryEvaluation } from "@/lib/mastery";
import type { QuestionSaveOrigin } from "@/lib/question/question-save-hooks";
import { QUESTION_SAVE_HOOKS } from "@/lib/question/question-save-hooks";
import { persistImageValue, persistOptionalImageValue } from "@/lib/media/persist";
import { getErrorMessage } from "@/lib/error-message";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { findDuplicateQuestion, recordDuplicateQuestion, runQuestionImportTransaction } from "@/lib/question/question-deduplication";
import { questionTextFingerprint } from "@/lib/question/question-fingerprint";
import { MAX_FIGURE_SVG_LENGTH, sanitizeFigureSvg } from "@/lib/figure-svg";
import { MAX_FIGURE_IMAGE_LENGTH, sanitizeFigureImage } from "@/lib/figure-image";
import { getDefaultPaperLevelGroupId, ensureDefaultPaperGroups } from "@/lib/paper-level";
import { MAX_PAPER_LEVEL_LENGTH } from "@/lib/constants/paper-level";
import { DEFAULT_FIGURE_ALIGN, DEFAULT_FIGURE_SCALE, FIGURE_ALIGNS, MAX_FIGURE_SCALE, MIN_FIGURE_SCALE } from "@/lib/figure-scale";
import { MAX_SUB_QUESTIONS, SubQuestionSchema, parseSubQuestions, serializeSubQuestions, splitSubQuestions, subQuestionTagNames } from "@/lib/question/sub-questions";
import { MAX_GEOGEBRA_COMMANDS_LENGTH, MAX_ORIGINAL_IMAGE_URL_LENGTH, isValidOriginalImageUrl } from "@/lib/question/input-limits";

const logger = createLogger('question-save');

export const importSchema = z.object({
    questionText: z.string().max(20000).nullish(),
    answerText: z.string().max(20000).nullish(),
    analysis: z.string().max(50000).nullish(),
    wrongAnswerText: z.string().max(20000).nullish(),
    mistakeAnalysis: z.string().max(50000).nullish(),
    mistakeStatus: z.string().max(30).nullish(),
    knowledgePoints: z.preprocess(
        (value) => typeof value === 'string' ? value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean) : value,
        z.array(z.string().trim().min(1).max(200)).max(100).optional(),
    ),
    originalImageUrl: z.string().trim().max(MAX_ORIGINAL_IMAGE_URL_LENGTH).default('').refine(
        isValidOriginalImageUrl,
        { message: 'originalImageUrl must be a bitmap data URI or a site-relative path' },
    ),
    subjectId: z.string().nullish(),
    subjectName: z.string().max(100).nullish(),
    gradeSemester: z.string().max(100).nullish(),
    recognizedGradeSemester: z.string().max(100).nullish(),
    paperLevel: z.string().max(MAX_PAPER_LEVEL_LENGTH).nullish(),
    difficultyStars: z.number().int().min(1).max(5).nullish(),
    hasFigure: z.boolean().optional(),
    figureSvg: z.string().max(MAX_FIGURE_SVG_LENGTH).nullish(),
    figureImage: z.string().max(MAX_FIGURE_IMAGE_LENGTH).nullish(),
    figureSource: z.enum(["svg", "image"]).optional(),
    figureScale: z.number().int().min(MIN_FIGURE_SCALE).max(MAX_FIGURE_SCALE).default(DEFAULT_FIGURE_SCALE),
    figureAlign: z.enum(FIGURE_ALIGNS).default(DEFAULT_FIGURE_ALIGN),
    geogebraCommands: z.string().max(MAX_GEOGEBRA_COMMANDS_LENGTH).nullish(),
    // 宽松接受：无法识别的题型在保存时规范化为 null，不因此拒绝整题
    questionType: z.string().max(200).nullish(),
    source: z.string().trim().max(200).nullish(),
    /** 多小问结构化内容；未提供时由保存逻辑按题干编号自动拆分 */
    subQuestions: z.array(SubQuestionSchema).max(MAX_SUB_QUESTIONS).optional(),
});

export type ImportQuestionInput = z.infer<typeof importSchema>;

export interface SaveQuestionOptions {
    /** 在写入错题（或重复题的做错记录）的同一数据库事务内执行；抛错时整笔回滚 */
    afterWrite?: (tx: Prisma.TransactionClient, saved: { id: string; duplicate: boolean }) => Promise<void>;
    /** 追加到 ErrorItem 创建数据中的额外字段（如 ocrText、errorType、source），与默认字段不冲突时使用 */
    extraErrorItemData?: Partial<Prisma.ErrorItemUncheckedCreateInput>;
    /** 题目入库的来源路径，缺省 'manual'；全局钩子按此区分来源（见 question-save-hooks.ts） */
    origin?: QuestionSaveOrigin;
}

/** 新题写入结果（ErrorItem 记录及其标签、错题本） */
export type SavedQuestionItem = Prisma.ErrorItemGetPayload<{ include: { tags: true; subject: { select: { id: true; name: true } } } }>;

/** 重复题写入结果：保留原有题目记录，并附带本次做错快照信息 */
export type SavedDuplicateItem = SavedQuestionItem & {
    duplicate: true;
    similarity: number;
    mistakeRecorded: true;
    practiceRecordId: string;
    message: string;
};

export type SaveQuestionResult =
    | { ok: true; status: 'created'; item: SavedQuestionItem }
    | { ok: true; status: 'duplicate'; item: SavedDuplicateItem }
    | { ok: false; error: QuestionSaveFailure };

function failure(error: unknown, stage: QuestionSaveFailure['stage']): SaveQuestionResult {
    return { ok: false, error: classifyQuestionSaveError(error, stage) };
}

/**
 * 为指定用户保存题目，返回领域结果：新题 created、重复题 duplicate、失败时携带可公开错误分类。
 * 失败时记录日志；调用方按需转换为 HTTP 响应（见 question-save-response.ts）。
 */
export async function saveQuestion(user: User, body: ImportQuestionInput, options: SaveQuestionOptions = {}): Promise<SaveQuestionResult> {
    let stage: QuestionSaveFailure['stage'] = 'save';
    try {
        return await saveQuestionInner(user, body, options, (next) => { stage = next; });
    } catch (error) {
        logger.error({
            error,
            errorMessage: error instanceof Error ? error.message : String(error),
            errorStack: error instanceof Error ? error.stack : undefined
        }, 'Error saving item');
        return failure(error, stage);
    }
}

async function saveQuestionInner(user: User, body: ImportQuestionInput, options: SaveQuestionOptions, setStage: (stage: QuestionSaveFailure['stage']) => void): Promise<SaveQuestionResult> {
    const {
        questionText,
        answerText,
        analysis,
        wrongAnswerText,
        mistakeAnalysis,
        mistakeStatus,
        knowledgePoints,
        originalImageUrl,
        subjectId: requestedSubjectId,
        subjectName,
        difficultyStars,
        geogebraCommands,
        source,
    } = body;
    // 题型规范化：无法识别时存 null
    const questionType = normalizeQuestionType(body.questionType);
    // 配图 SVG 入库前再净化一次，无效时丢弃
    const figureSvg = sanitizeFigureSvg(body.figureSvg);
    const figureImage = sanitizeFigureImage(body.figureImage);
    const hasFigure = !!body.hasFigure || figureSvg !== null || figureImage !== null;
    // 识别提示词已按小问输出结构化结果；旧模型或未提供时按题干与答案的编号自动拆分
    const subQuestions = serializeSubQuestions(
        body.subQuestions && body.subQuestions.length > 0
            ? body.subQuestions
            : splitSubQuestions(questionText, answerText),
    );

    // 旧版校对页会用空字符串表示未选卷别；仅校验明确指定的分组。
    const paperLevel = body.paperLevel?.trim();
    if (paperLevel) {
        const group = await prisma.paperGroup.findFirst({
            where: { id: paperLevel, userId: user.id, isActive: true },
            select: { id: true },
        });
        if (!group) {
            return {
                ok: false,
                error: {
                    code: 'QUESTION_SAVE_INVALID_PAPER_LEVEL',
                    stage: 'save',
                    status: 400,
                    errorCode: 'VALIDATION_ERROR',
                },
            };
        }
    }

    // subjectId 来自多个入口（网页、Openclaw、导入任务等），必须在领域层确认错题本可写（所有者或 edit 成员）。
    // 只依赖路由层校验会让共用保存函数产生跨用户的 ErrorItem → Subject 关联。
    if (requestedSubjectId) {
        if (!canWriteNotebook(await getNotebookRole(user.id, requestedSubjectId))) {
            return {
                ok: false,
                error: {
                    code: 'QUESTION_SAVE_REFERENCE_INVALID',
                    stage: 'save',
                    status: 409,
                    errorCode: 'DATABASE_ERROR',
                },
            };
        }
    }

    const duplicateBeforeRecognition = needsQuestionGradeRecognition(user, body)
        ? await findDuplicateQuestion(prisma, user.id, body) : null;
    setStage(needsQuestionGradeRecognition(user, body) && !duplicateBeforeRecognition ? 'grade' : 'save');
    const gradeResult = await prepareImportGrade(user, body, duplicateBeforeRecognition !== null);
    setStage('save');
    if (!gradeResult.ok) return { ok: false, error: gradeResult.failure };

    // 入库同时写入规范化指纹，后续判重按哈希/长度索引命中，不必全库拉取题干
    const storedQuestionText = typeof options.extraErrorItemData?.questionText === 'string'
        ? options.extraErrorItemData.questionText : questionText;
    const storedOcrText = typeof options.extraErrorItemData?.ocrText === 'string'
        ? options.extraErrorItemData.ocrText : null;
    const fingerprint = questionTextFingerprint(storedQuestionText, storedOcrText);

    // 事务外完成图片持久化（存档压缩 + 可选 S3 上传），避免在 SQLite 写事务内执行网络 I/O
    const persistedOriginalImageUrl = await persistImageValue(originalImageUrl);
    const persistedFigureImage = await persistOptionalImageValue(figureImage);
    const bodyForDuplicate = persistedOriginalImageUrl === originalImageUrl
        ? body
        : { ...body, originalImageUrl: persistedOriginalImageUrl };

    const write = async (tx: Prisma.TransactionClient) => {
        const duplicate = await findDuplicateQuestion(tx, user.id, body);
        if (duplicate) return recordDuplicateQuestion(tx, user.id, duplicate, bodyForDuplicate);

        // 事务内确保默认分组存在（并发安全），并解析默认卷别
        let resolvedPaperLevel: string | null = paperLevel || null;
        if (!resolvedPaperLevel) {
            await ensureDefaultPaperGroups(user.id, tx);
            resolvedPaperLevel = await getDefaultPaperLevelGroupId(user.id, difficultyStars, tx);
        }

        // 未指定错题本时，按学科名匹配或新建错题本
        let subjectId: string | undefined = requestedSubjectId || undefined;
        if (!subjectId && typeof subjectName === 'string' && subjectName.trim()) {
            subjectId = (await resolveNotebookForSubject(user.id, subjectName, tx)).id;
        }

        const finalGradeSemester = gradeResult.gradeSemester;

        // 处理知识点标签（限定在当前错题本的标签体系内）
        // 小问标签并入整题汇总，保证标签关系里存在逐问知识点，统计按名称也能归入当前体系
        const subTagNames = parseSubQuestions(subQuestions)
            .flatMap(subQuestionTagNames);
        const tagNames: string[] = [...new Set([
            ...(Array.isArray(knowledgePoints) ? knowledgePoints : []),
            ...subTagNames,
        ])];

        // 推断学科与标签体系（与新增错题时一致）
        const subject = await tx.subject.findUnique({ where: { id: subjectId || '' } });
        const { subjectKey, tagSet } = inferTagScope(subject);
        logger.debug({ subjectId, subjectName: subject?.name, subjectKey }, 'Subject inferred');

        const tagConnections = await resolveOrCreateTags(tx, {
            userId: user.id,
            tagNames,
            subjectKey,
            tagSet,
            gradeSemester: finalGradeSemester,
        });

        logger.info({ tagNames, tagConnectionsCount: tagConnections.length }, 'Creating ErrorItem with tags');

        // 创建错题记录
        try {
            const errorItem = await tx.errorItem.create({
                data: {
                    shortId: await generateUniqueShortId(tx),
                    seqNo: await allocateSeqNo(tx, user.id),
                    userId: user.id,
                    subjectId: subjectId || undefined,
                    originalImageUrl: persistedOriginalImageUrl,
                    questionText,
                    answerText,
                    analysis,
                    wrongAnswerText: wrongAnswerText || null,
                    mistakeAnalysis: mistakeAnalysis || null,
                    mistakeStatus: normalizeMistakeStatusForSave(mistakeStatus, wrongAnswerText),
                    gradeSemester: finalGradeSemester,
                    paperLevel: resolvedPaperLevel,
                    difficultyStars: difficultyStars ?? null,
                    hasFigure,
                    figureSvg,
                    figureImage: persistedFigureImage,
                    figureSource: body.figureSource ?? "svg",
                    figureScale: body.figureScale,
                    figureAlign: body.figureAlign,
                    geogebraCommands: geogebraCommands || null,
                    questionType,
                    source: source?.trim() || null,
                    subQuestions,
                    masteryLevel: 0,
                    ...options.extraErrorItemData,
                    normalizedHash: fingerprint?.normalizedHash ?? null,
                    normalizedLength: fingerprint?.normalizedLength ?? null,
                    tags: {
                        connect: tagConnections,
                    },
                },
                include: {
                    tags: true,
                    subject: { select: { id: true, name: true } },
                },
            });

            logger.info({ errorItemId: errorItem.id, tagsCount: errorItem.tags?.length || 0 }, 'ErrorItem created successfully');
            return errorItem;
        } catch (dbError) {
            logger.error({
                error: dbError,
                userId: user.id,
                subjectId,
                tagConnectionsCount: tagConnections.length
            }, 'Database error creating ErrorItem');
            throw dbError;
        }
    };
    const result = await runQuestionImportTransaction(async (tx) => {
        const written = await write(tx);
        const duplicate = 'duplicate' in written && written.duplicate === true;
        // 与错题写入同一事务提交：调用方的关联记录（如识别任务标记已保存）失败时整笔回滚
        await options.afterWrite?.(tx, { id: written.id, duplicate });
        // 全局钩子（fork 扩展点）在 afterWrite 之后、同一事务内依次执行；抛错时整笔回滚
        for (const hook of QUESTION_SAVE_HOOKS) {
            try {
                await hook(tx, { userId: user.id, errorItemId: written.id, duplicate, origin: options.origin ?? 'manual', input: body });
            } catch (hookError) {
                logger.error({
                    error: hookError,
                    errorMessage: getErrorMessage(hookError),
                    errorItemId: written.id,
                    userId: user.id,
                    origin: options.origin ?? 'manual',
                }, 'Question save hook failed');
                throw hookError;
            }
        }
        return written;
    });
    const duplicate = 'duplicate' in result && result.duplicate === true;
    if (duplicate) scheduleMasteryEvaluation([result.id]);
    return duplicate
        ? { ok: true, status: 'duplicate', item: result as SavedDuplicateItem }
        : { ok: true, status: 'created', item: result };
}
