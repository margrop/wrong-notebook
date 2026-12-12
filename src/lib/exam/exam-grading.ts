/**
 * 试卷作答照片的逐题 AI 批改。
 *
 * 按题目读取已切出的作答图像，调用 BaseAIProvider.gradeExamAnswer，
 * 把判定、得分与评语写入该题的 PracticeRecord；单题失败不影响其他题目，
 * 额度耗尽时停止后续调用并保留已成功的记录。
 */
import "server-only";

import { getAIService } from "@/lib/ai";
import { parseErrorCode } from "@/lib/ai/error-classification";
import type { AIService, ExamAnswerGradingInput, ExamAnswerGradingResult, ExamGradingVerdict } from "@/lib/ai/types";
import { consumeAiQuota, quotaRejectionCode } from "@/lib/ai-quota";
import { getErrorMessage } from "@/lib/error-message";
import { createLogger } from "@/lib/logger";
import { resolveImageToDataUrl } from "@/lib/media/persist";
import { scheduleMasteryEvaluation } from "@/lib/mastery";
import { getWritableErrorItemIds } from "@/lib/notebook-access";
import { prisma } from "@/lib/prisma";
import { readReview } from "./exam-review-cache";
import { resolveQuestionMode } from "./exam-types";
import { parseSubQuestions, splitSubQuestions } from "@/lib/question/sub-questions";
import type { SubQuestion } from "@/lib/question/sub-questions";
import { deriveSubResultOutcome, serializeSubResults } from "@/lib/question/sub-results";
import type { SubQuestionResult } from "@/lib/question/sub-results";
import type { PracticeResult } from "@/types/api";
import type { User } from "@prisma/client";

const logger = createLogger('exam-grading');

/** 同时进行的单题批改数；模型并发上限仍由 AI 服务自身控制 */
export const EXAM_GRADING_CONCURRENCY = 3;

/** 单题批改失败的明确状态码 */
export type ExamGradingFailureCode =
    | 'EXAM_NOT_FOUND'
    | 'QUESTION_NOT_FOUND'
    | 'QUESTION_NOT_READY'
    | 'NO_ANSWER_CROP'
    | 'QUOTA_EXHAUSTED'
    | string; // AI_* 归类错误码

export interface ExamGradingFailure {
    questionId: string;
    code: ExamGradingFailureCode;
    message: string | null;
}

export interface ExamGradingSuccess {
    questionId: string;
    attemptId: string | null;
    cropId?: string;
    parts?: ExamAnswerGradingResult["subResults"];
    verdict: ExamGradingVerdict;
    /** AI 给出的得分百分比 0~100 */
    scorePercent: number;
    /** 按本题分值换算后的实际得分；未设分值时为 null */
    score: number | null;
    comment: string;
}

export interface ExamGradingRunResult {
    graded: ExamGradingSuccess[];
    failures: ExamGradingFailure[];
    /** 因额度/授权中止时记录拒绝码；其余情况为 null */
    quotaCode: string | null;
}

/** 逐题批改的入参 */
export interface GradeExamQuestionsInput {
    paperId: string;
    userId: string;
    /** 发起调用的登录用户，用于额度与授权检查 */
    user: User;
    /** 指定题目 ID；省略时批改所有已生成且已有作答切图的题 */
    preview?: boolean;
    forceSingle?: boolean;
    questionIds?: string[];
    language?: 'zh' | 'en';
}

/** 单题批改映射出的作答记录字段 */
export interface GradedAttemptDraft {
    result: PracticeResult;
    isCorrect: boolean;
    score: number | null;
    subResults: string | null;
    comment: string;
}

interface GradeTarget {
    id: string;
    status: string;
    errorItemId: string | null;
    questionText: string | null;
    answerText: string | null;
    analysis: string | null;
    figureSvg: string | null;
    score: number | null;
    questionType: string | null;
    errorItemQuestionType: string | null;
    subjectName: string | null;
    /** 原题保存的小问 JSON；原题直出模式沿用 */
    errorItemSubQuestions: string | null;
    subQuestions: SubQuestion[];
    cropId?: string;
    aiReview?: string | null;
    cropImage: string | null;
}

const VERDICT_LABELS: Record<'zh' | 'en', Record<ExamGradingVerdict, string>> = {
    zh: { correct: '正确', partial: '部分正确', wrong: '错误' },
    en: { correct: 'Correct', partial: 'Partially correct', wrong: 'Incorrect' },
};

/** 分值最多保留一位小数 */
function roundScore(value: number): number {
    return Math.round(value * 10) / 10;
}

/** partial 计入 PracticeResult 的 wrong，细粒度判定保留在评语里 */
function toPracticeResult(verdict: ExamGradingVerdict): PracticeResult {
    return verdict === 'correct' ? 'correct' : 'wrong';
}

/** 评语前缀：保留 AI 判定等级与百分比，便于人工核对 */
function gradingComment(verdict: ExamGradingVerdict, percent: number, comment: string, language: 'zh' | 'en'): string {
    const label = VERDICT_LABELS[language][verdict];
    return language === 'en'
        ? `AI verdict: ${label} (${percent}%). ${comment}`
        : `AI 判定：${label}（${percent}%）。${comment}`;
}

/**
 * 把 AI 判定映射成 PracticeRecord 字段：
 * - 单题按百分比换算本题分值，未设分值时不写得分；
 * - 多小问按每问分值上限（本题分值均分）换算各问得分，整题得分取各问之和；
 * - 逐问结果写入 subResults，整题结果由各问汇总，与手动录入保持一致。
 */
export function mapExamGradingResult(
    grading: ExamAnswerGradingResult,
    questionScore: number | null,
    subQuestions: SubQuestion[],
    language: 'zh' | 'en' = 'zh',
): GradedAttemptDraft {
    if (subQuestions.length === 0) {
        const comment = gradingComment(grading.verdict, grading.score, grading.comment, language);
        return {
            result: toPracticeResult(grading.verdict),
            isCorrect: grading.verdict === 'correct',
            score: questionScore === null ? null : roundScore(questionScore * grading.score / 100),
            subResults: null,
            comment,
        };
    }

    const parts = new Map(grading.subResults.map((part) => [part.index, part]));
    const perQuestionMax = questionScore === null ? null : questionScore / subQuestions.length;
    const rows: SubQuestionResult[] = subQuestions.map((subQuestion) => {
        const part = parts.get(subQuestion.index) ?? { index: subQuestion.index, verdict: 'wrong' as const, score: 0, comment: '未判定' };
        return {
            index: subQuestion.index,
            result: toPracticeResult(part.verdict),
            score: perQuestionMax === null ? null : roundScore(perQuestionMax * part.score / 100),
            wrongAnswerText: null,
            mistakeAnalysis: gradingComment(part.verdict, part.score, part.comment, language),
        };
    });
    const outcome = deriveSubResultOutcome(rows);
    return {
        result: outcome.result,
        isCorrect: outcome.isCorrect,
        score: outcome.score,
        subResults: serializeSubResults(rows),
        comment: gradingComment(grading.verdict, grading.score, grading.comment, language),
    };
}

/** 从 JPEG/PNG/WebP Data URI 取出 base64 与 MIME 类型；格式不符时返回 null */
export function splitAnswerImage(image: string): { base64: string; mimeType: string } | null {
    const match = /^data:(image\/(?:png|jpe?g|webp));base64,(.+)$/.exec(image);
    if (!match) return null;
    return { mimeType: match[1], base64: match[2] };
}

function buildSubQuestions(question: GradeTarget, mode: string): SubQuestion[] {
    return mode === 'original'
        ? parseSubQuestions(question.errorItemSubQuestions)
        : splitSubQuestions(question.questionText, question.answerText);
}

/** 题目上保存的小问 JSON 只在原题直出模式使用，随题目查询一并取出 */
interface GradeQuestionRow extends Omit<GradeTarget, 'subjectName' | 'errorItemQuestionType' | 'cropImage' | 'subQuestions' | 'errorItemSubQuestions'> {
    errorItem: { subQuestions: string | null; questionType: string | null; subject: { name: string } | null } | null;
    answerCrops: { id: string; image: string; aiReview: string | null }[];
}

function toTarget(row: GradeQuestionRow, mode: string): GradeTarget {
    const target: GradeTarget = {
        id: row.id,
        status: row.status,
        errorItemId: row.errorItemId,
        questionText: row.questionText,
        answerText: row.answerText,
        analysis: row.analysis,
        figureSvg: row.figureSvg,
        score: row.score,
        questionType: row.questionType,
        errorItemQuestionType: row.errorItem?.questionType ?? null,
        subjectName: row.errorItem?.subject?.name ?? null,
        errorItemSubQuestions: row.errorItem?.subQuestions ?? null,
        aiReview: row.answerCrops[0]?.aiReview,
        cropId: row.answerCrops[0]?.id,
        cropImage: row.answerCrops[0]?.image ?? null,
        subQuestions: [],
    };
    target.subQuestions = buildSubQuestions(target, mode);
    return target;
}

/** 作答记录写入字段；source 固定 exam，评语存入 mistakeAnalysis，供掌握评估与详情展示读取 */
function buildAttemptData(question: GradeTarget, draft: GradedAttemptDraft, userId: string, difficulty: string | null) {
    return {
        userId,
        errorItemId: question.errorItemId,
        examQuestionId: question.id,
        source: 'exam' as const,
        result: draft.result,
        isCorrect: draft.isCorrect,
        difficulty,
        subject: question.subjectName,
        questionText: question.questionText,
        answerText: question.answerText,
        analysis: question.analysis,
        figureSvg: question.figureSvg,
        mistakeAnalysis: draft.comment,
        ...(draft.subResults ? { subResults: draft.subResults } : {}),
        ...(draft.score !== null ? { score: draft.score } : {}),
    };
}

/**
 * 逐题并发批改。每题成功即写入一条作答记录，失败只记状态码；
 * 额度拒绝时停止发起后续调用，已成功的题目保留。
 */
export async function gradeExamQuestions(input: GradeExamQuestionsInput): Promise<ExamGradingRunResult> {
    const { paperId, userId, user, language = 'zh' } = input;
    const paper = await prisma.examPaper.findUnique({
        where: { id: paperId },
        select: {
            userId: true,
            mode: true,
            difficulty: true,
            questions: {
                where: input.questionIds ? { id: { in: [...new Set(input.questionIds)] } } : { status: 'ready' },
                orderBy: { order: 'asc' },
                select: {
                    id: true,
                    status: true,
                    mode: true,
                    errorItemId: true,
                    questionText: true,
                    answerText: true,
                    analysis: true,
                    figureSvg: true,
                    score: true,
                    questionType: true,
                    errorItem: { select: { subQuestions: true, questionType: true, subject: { select: { name: true } } } },
                    answerCrops: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { id: true, image: true, aiReview: true } },
                },
            },
        },
    });
    if (!paper || paper.userId !== userId) {
        throw new Error('EXAM_NOT_FOUND');
    }

    const byId = new Map(paper.questions.map((question) => [question.id, toTarget(question, resolveQuestionMode(question.mode, paper.mode === 'original' ? 'original' : 'generate'))]));
    const requested = input.questionIds
        ? [...new Set(input.questionIds)]
        : paper.questions.filter((question) => question.answerCrops.length > 0).map((question) => question.id);

    const slots: (ExamGradingSuccess | ExamGradingFailure)[] = requested.map((questionId) => {
        const target = byId.get(questionId);
        if (!target) return { questionId, code: 'QUESTION_NOT_FOUND', message: null };
        return { questionId, code: 'PENDING', message: null } as ExamGradingFailure;
    });

    const difficulty = paper.mode === 'original' ? null : paper.difficulty;
    let quotaCode: string | null = null;
    let stopped = false;
    const affected = new Set<string>();
    let ai: AIService | null = null;
    let aiError: ExamGradingFailure | null = null;

    try {
        ai = await getAIService({ userId, kind: 'grade' });
    } catch (error) {
        aiError = { questionId: '', code: parseErrorCode(error), message: getErrorMessage(error).slice(0, 300) };
        logger.warn({ error, userId, paperId }, 'Failed to create AI service for exam grading');
    }

    const gradeOne = async (slotIndex: number) => {
        const questionId = requested[slotIndex];
        const target = byId.get(questionId);
        if (!target) return;
        const cached = input.preview && !input.forceSingle && readReview(target.aiReview);
        if (cached) {
            slots[slotIndex] = { ...cached, questionId, cropId: target.cropId, attemptId: null };
            return;
        }
        if (stopped || !ai) {
            slots[slotIndex] = {
                questionId,
                code: quotaCode ?? aiError?.code ?? 'AI_UNKNOWN_ERROR',
                message: quotaCode ? null : aiError?.message ?? null,
            };
            return;
        }
        if (target.status !== 'ready' || !target.questionText) {
            slots[slotIndex] = { questionId, code: 'QUESTION_NOT_READY', message: null };
            return;
        }
        const resolvedCropDataUrl = target.cropImage ? await resolveImageToDataUrl(target.cropImage) : null;
        const image = resolvedCropDataUrl ? splitAnswerImage(resolvedCropDataUrl) : null;
        if (!image) {
            slots[slotIndex] = { questionId, code: 'NO_ANSWER_CROP', message: null };
            return;
        }

        const limited = await consumeAiQuota(user, 'grade');
        if (limited) {
            quotaCode = await quotaRejectionCode(limited);
            stopped = true;
            slots[slotIndex] = { questionId, code: 'QUOTA_EXHAUSTED', message: quotaCode };
            return;
        }

        const gradingInput: ExamAnswerGradingInput = {
            questionText: target.questionText,
            answerText: target.answerText ?? '',
            analysis: target.analysis,
            questionType: target.questionType ?? target.errorItemQuestionType,
            imageBase64: image.base64,
            mimeType: image.mimeType,
            subQuestions: target.subQuestions.length > 0
                ? target.subQuestions.map((subQuestion) => ({
                    index: subQuestion.index,
                    questionText: subQuestion.stem,
                    answerText: subQuestion.answer || target.answerText || '',
                    studentAnswerText: null,
                }))
                : null,
            language,
        };

        let grading: ExamAnswerGradingResult;
        try {
            grading = await ai.gradeExamAnswer(gradingInput);
        } catch (error) {
            slots[slotIndex] = { questionId, code: parseErrorCode(error), message: getErrorMessage(error).slice(0, 300) };
            logger.warn({ error, userId, paperId, questionId }, 'Exam answer grading failed');
            return;
        }

        const draft = mapExamGradingResult(grading, target.score, target.subQuestions, language);
        // 成功即保存到批改所用的切图。切图若已被替换，迟到的响应不能覆盖新照片。
        if (input.preview) {
            const review = {
                verdict: grading.verdict, scorePercent: grading.score, score: draft.score,
                comment: draft.comment, parts: grading.subResults, confirmed: false,
            };
            try {
                if (!target.cropId) throw new Error('NO_ANSWER_CROP');
                const saved = await prisma.examAnswerCrop.updateMany({
                    where: { id: target.cropId, questionId },
                    data: { aiReview: JSON.stringify(review) },
                });
                slots[slotIndex] = saved.count === 1
                    ? { ...review, questionId, attemptId: null, cropId: target.cropId }
                    : { questionId, code: 'CROP_CHANGED', message: null };
            } catch (error) {
                logger.error({ error, questionId }, '保存切图评语失败');
                slots[slotIndex] = { questionId, code: 'REVIEW_SAVE_FAILED', message: null };
            }
            return;
        }
        try {
            const record = await prisma.$transaction(async (tx) => {
                const created = await tx.practiceRecord.create({
                    data: buildAttemptData(target, draft, userId, difficulty),
                    select: { id: true },
                });
                await tx.examPaper.update({ where: { id: paperId }, data: { resultsRecordedAt: new Date() } });
                return created;
            });
            slots[slotIndex] = {
                questionId,
                attemptId: record.id,
                verdict: grading.verdict,
                scorePercent: grading.score,
                score: draft.score,
                comment: draft.comment,
            };
            if (target.errorItemId) affected.add(target.errorItemId);
        } catch (error) {
            slots[slotIndex] = { questionId, code: parseErrorCode(error), message: getErrorMessage(error).slice(0, 300) };
            logger.error({ error, userId, paperId, questionId }, 'Failed to save exam grading record');
        }
    };

    let next = 0;
    const worker = async () => {
        while (next < requested.length) {
            const index = next;
            next += 1;
            await gradeOne(index);
        }
    };
    await Promise.all(Array.from({ length: Math.min(EXAM_GRADING_CONCURRENCY, requested.length) }, worker));

    // 只读或被移除成员批改时不得覆写共享错题本所有者的掌握度
    const writableAffected = input.preview ? [] : await getWritableErrorItemIds(userId, [...affected]);
    if (writableAffected.length > 0) scheduleMasteryEvaluation(writableAffected);

    const graded: ExamGradingSuccess[] = [];
    const failures: ExamGradingFailure[] = [];
    slots.forEach((slot) => {
        if ('attemptId' in slot) graded.push(slot);
        else failures.push(slot);
    });
    return { graded, failures, quotaCode };
}
