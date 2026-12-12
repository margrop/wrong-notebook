/**
 * 导入步骤：复习计划与试卷（含题目）。
 */
import { normalizeReview } from "@/lib/exam/exam-review-cache";
import { EXAM_DIFFICULTIES, EXAM_MODES, summarizePaperStatus } from "@/lib/exam/exam";
import { sanitizeFigureSvg } from "@/lib/figure-svg";
import { sanitizeFigureImage, sanitizeUploadedFigureImage } from "@/lib/figure-image";
import { normalizeFigureSource } from "@/lib/figure-scale";
import { normalizeFigureAlign, normalizeFigureScale } from "@/lib/figure-scale";
import { normalizeCustomAnswerSpacePx } from "@/lib/exam/exam-answer-space";
import { parsePrintRegions, serializePrintRegions } from "@/lib/exam/exam-regions";
import { MAX_ANSWER_CROP_IMAGE_CHARS, MAX_ANSWER_SHEET_IMAGE_CHARS, parseQrAnchors, sanitizeAnswerImage, serializeQrAnchors } from "@/lib/exam/exam-answer-crop";
import { normalizeExamScore } from "@/lib/exam/exam-score";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { mapSubjectIds } from "@/lib/backup/import-parser";
import type { ImportContext } from "./types";

/** 5. 导入 review schedules */
export async function importReviewSchedules(ctx: ImportContext): Promise<void> {
    const { tx, normalized, stats, errorItemIdMap } = ctx;
    for (const schedule of normalized.reviewSchedules) {
        const newErrorItemId = errorItemIdMap.get(schedule.raw.errorItemId);
        if (newErrorItemId && schedule.scheduledFor) {
            // 去重：同一 errorItem + 相同 scheduledFor 视为重复
            const existingSchedule = await tx.reviewSchedule.findFirst({
                where: {
                    errorItemId: newErrorItemId,
                    scheduledFor: schedule.scheduledFor,
                },
            });
            if (existingSchedule) continue;

            await tx.reviewSchedule.create({
                data: {
                    errorItemId: newErrorItemId,
                    scheduledFor: schedule.scheduledFor,
                    completedAt: schedule.completedAt,
                    isCorrect: schedule.raw.isCorrect,
                },
            });
            stats.reviewSchedulesCreated++;
        }
    }
}

/** 6. 导入试卷：同一用户下标题和创建时间都相同视为已导入过，只建立题目映射 */
export async function importExamPapers(ctx: ImportContext): Promise<void> {
    const { tx, user, importAll, normalized, stats, examPaperIdMap, examQuestionIdMap, examQuestionOwnerMap, subjectIdMap, errorItemIdMap, errorItemOwnerMap, bankQuestionIdMap } = ctx;
    for (const paper of normalized.examPapers) {
        const { raw } = paper;
        const targetUserId = importAll ? raw.userId : user.id;
        const questions = Array.isArray(raw.questions) ? raw.questions : [];
        const existing = paper.createdAt && await tx.examPaper.findFirst({
            where: { userId: targetUserId, title: raw.title, createdAt: paper.createdAt },
            select: { id: true, questions: { select: { id: true, order: true } } },
        });
        if (existing) {
            examPaperIdMap.set(raw.id, existing.id);
            for (const question of questions) {
                const matched = existing.questions.find((candidate) => candidate.order === question.order);
                if (matched) {
                    examQuestionIdMap.set(question.id, matched.id);
                    examQuestionOwnerMap.set(question.id, targetUserId);
                }
            }
            continue;
        }

        const created = await tx.examPaper.create({
            data: {
                userId: targetUserId,
                title: String(raw.title || ''),
                status: paper.statuses.length > 0 ? summarizePaperStatus(paper.statuses) : 'failed',
                scope: paper.scope,
                mode: paper.mode,
                difficulty: paper.difficulty,
                requestedCount: paper.requestedCount,
                subjectIds: mapSubjectIds(raw.subjectIds, subjectIdMap),
                tagNames: paper.tagNames,
                groupByType: paper.groupByType,
                resultsRecordedAt: paper.resultsRecordedAt,
                createdAt: paper.createdAt,
                updatedAt: paper.updatedAt,
            },
        });
        for (const [index, question] of questions.entries()) {
            const errorItemId = question.errorItemId && errorItemOwnerMap.get(question.errorItemId) === targetUserId
                ? errorItemIdMap.get(question.errorItemId) : undefined;
            const figureImage = sanitizeFigureImage(question.figureImage);
            const figureUploadImage = sanitizeUploadedFigureImage(question.figureUploadImage);
            const createdQuestion = await tx.examQuestion.create({
                data: {
                    paperId: created.id,
                    order: Number.isInteger(question.order) ? question.order : index,
                    errorItemId,
                    // 整站导入时按题库 ID 映射；个人导入不还原题库，保留原引用供已有全站题库匹配
                    bankQuestionId: typeof question.bankQuestionId === 'string' && question.bankQuestionId
                        ? (importAll ? bankQuestionIdMap.get(question.bankQuestionId) ?? null : question.bankQuestionId)
                        : null,
                    sourceShortId: String(question.sourceShortId || ''),
                    mode: typeof question.mode === 'string' && (EXAM_MODES as readonly string[]).includes(question.mode) ? question.mode : null,
                    difficulty: typeof question.difficulty === 'string' && (EXAM_DIFFICULTIES as readonly string[]).includes(question.difficulty) ? question.difficulty : null,
                    status: paper.statuses[index],
                    questionText: question.questionText,
                    answerText: question.answerText,
                    analysis: question.analysis,
                    figureSvg: sanitizeFigureSvg(question.figureSvg),
                    figureImage,
                    figureUploadImage,
                    figureSource: normalizeFigureSource(question.figureSource, {
                        svg: sanitizeFigureSvg(question.figureSvg),
                        image: figureImage,
                        upload: figureUploadImage,
                    }),
                    figureScale: normalizeFigureScale(question.figureScale),
                    figureAlign: normalizeFigureAlign(question.figureAlign),
                    answerSpacePx: normalizeCustomAnswerSpacePx(question.answerSpacePx),
                    score: normalizeExamScore(question.score ?? null),
                    questionType: normalizeQuestionType(question.questionType),
                    // 旧备份无该字段；格式不合法的区域按未记录处理
                    printRegions: serializePrintRegions(parsePrintRegions(question.printRegions) ?? []),
                    qrMarkers: serializePrintRegions(parsePrintRegions(question.qrMarkers) ?? []),
                    error: question.error,
                },
            });
            examQuestionIdMap.set(question.id, createdQuestion.id);
            examQuestionOwnerMap.set(question.id, targetUserId);
        }

        // 作答照片页按页导入；题目的 ID 映射已在上面建好，切图只保留仍存在的题目
        const importedPages = new Set<number>();
        for (const [index, sheet] of paper.answerSheets.entries()) {
            const page = Number.isInteger(sheet.raw.page) && sheet.raw.page > 0 ? sheet.raw.page : index + 1;
            if (importedPages.has(page)) continue;
            // 整页照片必须是安全的位图 Data URI；旧备份或外部文件含 SVG 脚本时跳过该页
            const sheetImage = sanitizeAnswerImage(sheet.raw.image, MAX_ANSWER_SHEET_IMAGE_CHARS);
            if (!sheetImage) continue;
            importedPages.add(page);
            const crops = [];
            for (const { raw: crop, createdAt, updatedAt } of sheet.crops) {
                const questionId = examQuestionIdMap.get(crop.questionId);
                if (!questionId) continue;
                const image = sanitizeAnswerImage(crop.image, MAX_ANSWER_CROP_IMAGE_CHARS);
                if (!image) continue;
                crops.push({
                    aiReview: normalizeReview(crop.aiReview),
                    questionId,
                    image,
                    source: ['qr', 'manual'].includes(crop.source) ? crop.source : 'qr',
                    // 日期已按导入侧规范化；非法日期不再传给 Prisma，由数据库按当前时间写入
                    createdAt,
                    updatedAt,
                });
            }
            await tx.examAnswerSheet.create({
                data: {
                    paperId: created.id,
                    userId: targetUserId,
                    page,
                    image: sheetImage,
                    width: Number.isInteger(sheet.raw.width) && sheet.raw.width > 0 ? sheet.raw.width : 1,
                    height: Number.isInteger(sheet.raw.height) && sheet.raw.height > 0 ? sheet.raw.height : 1,
                    anchors: serializeQrAnchors(parseQrAnchors(sheet.raw.anchors) ?? []),
                    createdAt: sheet.createdAt,
                    updatedAt: sheet.updatedAt,
                    crops: { create: crops },
                },
            });
            stats.examAnswerSheetsCreated++;
            stats.examAnswerCropsCreated += crops.length;
        }

        examPaperIdMap.set(raw.id, created.id);
        stats.examPapersCreated++;
    }
}
