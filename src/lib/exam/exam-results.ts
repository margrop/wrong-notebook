import "server-only";

import { readReview } from "./exam-review-cache";
import { prisma } from "@/lib/prisma";
import { normalizeFigureSource } from "@/lib/figure-scale";
import { parseSubQuestions, splitSubQuestions } from "@/lib/question/sub-questions";
import { deriveSubResultOutcome, missingSubQuestionIndexes, normalizeSubResults, serializeSubResults } from "@/lib/question/sub-results";
import { resolveQuestionDifficulty, resolveQuestionMode } from "@/lib/exam/exam-types";
import type { ExamMode } from "@/lib/exam/exam-types";

/** 作答结果录入与原题快照复制。 */

export interface ExamResultInput {
    questionId: string;
    cropId?: string;
    comment?: string;
    /** 整题结果；提供逐小问结果时由服务端汇总 */
    result?: 'correct' | 'wrong' | 'not_attempted' | null;
    /** 逐小问结果：index/result/score/wrongAnswerText/mistakeAnalysis */
    subResults?: unknown[];
    /** 本次作答的整题得分；有小问结果时以各小问得分之和为准 */
    score?: number;
}

/**
 * 录入试卷结果：同一题可多次录入，每次作为一条新的举一反三记录写入原题历史（未选择结果的题目跳过），
 * 返回需要重新评估掌握概率的原题 ID
 */
export async function recordExamResults(paperId: string, userId: string, takenAt: Date, results: ExamResultInput[]): Promise<string[]> {
    const paper = await prisma.examPaper.findUnique({
        where: { id: paperId },
        select: {
            userId: true,
            difficulty: true,
            mode: true,
            questions: {
                select: {
                    id: true,
                    errorItemId: true,
                    mode: true,
                    difficulty: true,
                    questionText: true,
                    answerText: true,
                    analysis: true,
                    figureSvg: true,
                    errorItem: { select: { subQuestions: true, subject: { select: { name: true } } } },
                },
            },
        },
    });
    if (!paper || paper.userId !== userId) {
        throw new Error('EXAM_NOT_FOUND');
    }

    const paperMode = paper.mode as ExamMode;
    const questionMap = new Map(paper.questions.map((question) => [question.id, question]));
    const affected = new Set<string>();

    await prisma.$transaction(async (tx) => {
        for (const { questionId, result, subResults: rawSubResults, score, cropId, comment } of results) {
            const question = questionMap.get(questionId);
            // 原题已删除的题目无法计入举一反三记录
            if (!question?.errorItemId) continue;

            let review: ReturnType<typeof readReview> = null;
            if (cropId) {
                const latest = await tx.examAnswerCrop.findFirst({
                    where: { questionId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, aiReview: true },
                });
                if (latest?.id !== cropId) throw new Error('CROP_CHANGED');
                review = readReview(latest.aiReview);
                if (review && review.comment !== comment) throw new Error('CROP_CHANGED');
            }
            const effectiveMode = resolveQuestionMode(question.mode, paperMode);
            // 原题直出没有 AI 生成难度；变式题取单题难度（缺省回退卷面难度）
            const recordDifficulty = effectiveMode === 'original'
                ? null
                : resolveQuestionDifficulty(question.difficulty, paper.difficulty);

            let effectiveResult = result ?? null;
            let effectiveScore = score ?? null;
            let serializedSubResults: string | null = null;
            if (rawSubResults && rawSubResults.length > 0) {
                // 原题直出沿用错题已保存的小问（含人工修正的边界），变式题按题目文字拆分
                const subQuestions = effectiveMode === 'original'
                    ? parseSubQuestions(question.errorItem?.subQuestions)
                    : splitSubQuestions(question.questionText, question.answerText);
                if (subQuestions.length === 0) throw new Error('SUB_RESULTS_INVALID');
                const normalized = normalizeSubResults(rawSubResults, subQuestions);
                if (missingSubQuestionIndexes(normalized, subQuestions).length > 0) throw new Error('SUB_RESULTS_INVALID');
                const derived = deriveSubResultOutcome(normalized);
                effectiveResult = derived.result;
                effectiveScore = derived.score;
                serializedSubResults = serializeSubResults(normalized);
            }
            // 未选择整题结果且无小问结果时跳过
            if (effectiveResult === null) continue;

            // 照片重判复核后更新当前 AI 记录。手工记录、其他用户及以前的历史均不改动。
            const current = cropId && comment ? await tx.practiceRecord.findFirst({
                where: { userId, examQuestionId: question.id, source: 'exam' },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                select: { id: true, mistakeAnalysis: true },
            }) : null;
            if (cropId && review) {
                await tx.examAnswerCrop.update({
                    where: { id: cropId }, data: { aiReview: JSON.stringify({ ...review, confirmed: true }) },
                });
            }
            if (current?.mistakeAnalysis && /^(AI 判定：|AI verdict: )/.test(current.mistakeAnalysis)) {
                await tx.practiceRecord.update({
                    where: { id: current.id },
                    data: {
                        result: effectiveResult, isCorrect: effectiveResult === 'correct',
                        score: effectiveScore, subResults: serializedSubResults, mistakeAnalysis: comment,
                    },
                });
                affected.add(question.errorItemId);
                continue;
            }
            await tx.practiceRecord.create({
                data: {
                    userId,
                    errorItemId: question.errorItemId,
                    examQuestionId: question.id,
                    source: 'exam',
                    ...(comment ? { mistakeAnalysis: comment } : {}),
                    result: effectiveResult,
                    isCorrect: effectiveResult === 'correct',
                    createdAt: takenAt,
                    difficulty: recordDifficulty,
                    subject: question.errorItem?.subject?.name ?? null,
                    questionText: question.questionText,
                    answerText: question.answerText,
                    analysis: question.analysis,
                    figureSvg: question.figureSvg,
                    ...(serializedSubResults ? { subResults: serializedSubResults } : {}),
                    ...(effectiveScore !== null ? { score: effectiveScore } : {}),
                },
            });
            affected.add(question.errorItemId);
        }
        if (affected.size > 0) {
            await tx.examPaper.update({ where: { id: paperId }, data: { resultsRecordedAt: new Date() } });
        }
    });

    return [...affected];
}

/** 从原题快照复制组卷所需字段，用于原题直出模式（不调用 AI） */
export function snapshotOriginalQuestion(item: {
    questionText: string | null;
    answerText: string | null;
    analysis: string | null;
    figureSvg: string | null;
    figureImage: string | null;
    figureUploadImage: string | null;
    figureSource: string;
    figureScale: number;
    figureAlign: string;
    answerSpacePx: number | null;
    questionType: string | null;
}) {
    return {
        questionText: item.questionText,
        answerText: item.answerText,
        analysis: item.analysis,
        figureSvg: item.figureSvg,
        figureImage: item.figureImage ?? null,
        figureUploadImage: item.figureUploadImage ?? null,
        figureSource: normalizeFigureSource(item.figureSource, {
            svg: item.figureSvg,
            image: item.figureImage,
            upload: item.figureUploadImage,
        }),
        figureScale: item.figureScale,
        figureAlign: item.figureAlign,
        answerSpacePx: item.answerSpacePx,
        questionType: item.questionType,
        status: 'ready' as const,
    };
}

/** 原题直出模式需要查询的快照字段（按抽题顺序重排后用于建题） */
export const ORIGINAL_SNAPSHOT_SELECT = {
    id: true,
    shortId: true,
    questionText: true,
    answerText: true,
    analysis: true,
    figureSvg: true,
    figureImage: true,
    figureUploadImage: true,
    figureSource: true,
    figureScale: true,
    figureAlign: true,
    answerSpacePx: true,
    questionType: true,
} as const;

