import "server-only";

import { prisma } from "@/lib/prisma";
import { runSerializedBatchTransaction } from "@/lib/db-write-queue";
import { getAIService } from "@/lib/ai";
import type { DifficultyLevel } from "@/lib/ai/types";
import { createLogger } from "@/lib/logger";
import { runReservedTask, startBackgroundTask } from "@/lib/background-tasks";
import { resolveNotebookScope, SUBJECT_DISPLAY_NAMES } from "@/lib/notebook-scope";
import { getActiveCustomQuestionTypes } from "@/lib/question/custom-question-type-store";
import { normalizeFigureSource } from "@/lib/figure-scale";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { parseTagNames } from "@/lib/exam/exam-selection";
import { refreshPaperStatus } from "@/lib/exam/exam-status";
import { ORIGINAL_SNAPSHOT_SELECT, snapshotOriginalQuestion } from "@/lib/exam/exam-results";
import { resolveQuestionDifficulty } from "@/lib/exam/exam-types";
import type { ExamDifficulty } from "@/lib/exam/exam-types";
import type { BackgroundTaskHandle } from "@/lib/background-tasks";

const logger = createLogger('exam');

/** question：生成/更换为举一反三变式题；original：恢复为来源原题（0 AI 额度）；answer：只重新生成解答 */
export const EXAM_REGENERATE_MODES = ['question', 'answer', 'original'] as const;
export type ExamRegenerateMode = typeof EXAM_REGENERATE_MODES[number];

export interface RegeneratedExamQuestion {
    status: string;
    mode: string | null;
    difficulty: string | null;
    questionText: string | null;
    answerText: string | null;
    analysis: string | null;
    figureSvg: string | null;
    error: string | null;
}

const REGENERATED_SELECT = {
    status: true,
    mode: true,
    difficulty: true,
    questionText: true,
    answerText: true,
    analysis: true,
    figureSvg: true,
    error: true,
} as const;

export type ExamRegenerateErrorCode =
    | 'EXAM_QUESTION_NOT_FOUND'
    | 'QUESTION_GENERATING'
    | 'ORIGINAL_MODE'
    | 'HAS_RESULTS'
    | 'SOURCE_DELETED'
    | 'NO_QUESTION_TEXT';

/**
 * 在扣减 AI 额度前预检重新生成目标：题目归属、状态与模式。
 * regenerateExamQuestion 内部仍会再次校验（AI 期间可能录入结果），
 * 这里只负责把可在调用 AI 前判定的失败提前返回，避免白白扣除额度。
 */
export async function validateExamRegenerateTarget(
    paperId: string,
    questionId: string,
    userId: string,
    mode: ExamRegenerateMode,
): Promise<ExamRegenerateErrorCode | null> {
    const question = await prisma.examQuestion.findUnique({
        where: { id: questionId },
        select: {
            paperId: true,
            status: true,
            questionText: true,
            paper: { select: { userId: true, mode: true } },
            errorItem: { select: { id: true, questionText: true } },
            _count: { select: { practiceRecords: true } },
        },
    });
    if (!question || question.paperId !== paperId || question.paper.userId !== userId) {
        return 'EXAM_QUESTION_NOT_FOUND';
    }
    if (question.status === 'pending') {
        return 'QUESTION_GENERATING';
    }
    if (mode === 'question') {
        if (question._count.practiceRecords > 0) return 'HAS_RESULTS';
        if (!question.errorItem) return 'SOURCE_DELETED';
    } else if (mode === 'original') {
        if (question._count.practiceRecords > 0) return 'HAS_RESULTS';
        if (!question.errorItem) return 'SOURCE_DELETED';
        if (!question.errorItem.questionText?.trim()) return 'NO_QUESTION_TEXT';
    } else if (question.status !== 'ready' || !question.questionText?.trim()) {
        return 'NO_QUESTION_TEXT';
    }
    return null;
}

/**
 * 单独重新生成试卷中的一道题。AI 失败时保留原内容并抛出错误。
 * - question：生成新的举一反三题目及解答，已录入结果的题目不允许（HAS_RESULTS）
 * - answer：保留题目，只重新生成答案和解析，并同步该题已录入记录中的解答快照
 *
 * taskHandle 为路由层用 reserveBackgroundTask 预占的句柄（按 target 防重复），
 * 路由校验通过后才传入；内部用它包装 AI 调用并自动 succeed/fail。
 */
export async function regenerateExamQuestion(
    paperId: string,
    questionId: string,
    userId: string,
    mode: ExamRegenerateMode,
    language: 'zh' | 'en' = 'zh',
    taskHandle?: BackgroundTaskHandle,
    options?: { difficulty?: ExamDifficulty },
): Promise<RegeneratedExamQuestion> {
    const question = await prisma.examQuestion.findUnique({
        where: { id: questionId },
        select: {
            paperId: true,
            status: true,
            mode: true,
            difficulty: true,
            questionText: true,
            questionType: true,
            paper: { select: { userId: true, title: true, difficulty: true, mode: true } },
            errorItem: {
                select: {
                    ...ORIGINAL_SNAPSHOT_SELECT,
                    knowledgePoints: true,
                    gradeSemester: true,
                    tags: { select: { name: true } },
                    subject: { select: { name: true, stage: true, subjectKey: true } },
                },
            },
            _count: { select: { practiceRecords: true } },
        },
    });
    if (!question || question.paperId !== paperId || question.paper.userId !== userId) {
        taskHandle?.cancel();
        throw new Error('EXAM_QUESTION_NOT_FOUND');
    }
    if (question.status === 'pending') {
        taskHandle?.cancel();
        throw new Error('QUESTION_GENERATING');
    }
    // 预占句柄由路由层传入；未传入时（如测试直接调用）回退到普通登记
    const wrap = <T>(kind: Parameters<typeof startBackgroundTask>[0]['kind'], operation: () => Promise<T>): Promise<T> => {
        const task = taskHandle ?? startBackgroundTask({ userId, subject: question.paper.title, link: `/exams/${paperId}`, kind });
        return runReservedTask(task, operation);
    };

    if (mode === 'question') {
        if (question._count.practiceRecords > 0) {
            taskHandle?.cancel();
            throw new Error('HAS_RESULTS');
        }
        const source = question.errorItem;
        if (!source) {
            taskHandle?.cancel();
            throw new Error('SOURCE_DELETED');
        }

        const effectiveDifficulty = options?.difficulty ?? resolveQuestionDifficulty(question.difficulty, question.paper.difficulty);
        const questionType = normalizeQuestionType(question.questionType ?? source.questionType);
        const generated = await wrap('exam', async () => (await getAIService({ userId, kind: 'exam' })).generateSimilarQuestion(
            source.questionText || '',
            parseTagNames(source),
            language,
            effectiveDifficulty as DifficultyLevel,
            source.gradeSemester,
            source.figureSvg,
            questionType
        ));
        // AI 生成耗时较长，期间可能已录入结果，写入时再次确认
        const { count } = await prisma.examQuestion.updateMany({
            where: { id: questionId, practiceRecords: { none: {} } },
            data: {
                mode: 'generate',
                difficulty: effectiveDifficulty,
                status: 'ready',
                questionText: generated.questionText,
                answerText: generated.answerText,
                analysis: generated.analysis,
                figureSvg: generated.figureSvg ?? null,
                figureImage: source.figureImage,
                figureUploadImage: source.figureUploadImage,
                figureSource: generated.figureSvg ? 'svg' : normalizeFigureSource(source.figureSource, {
                    image: source.figureImage,
                    upload: source.figureUploadImage,
                }),
                ...(questionType ? { questionType } : {}),
                printRegions: null,
                qrMarkers: null,
                error: null,
            },
        });
        if (count === 0) throw new Error('HAS_RESULTS');
        await refreshPaperStatus(paperId);
    } else if (mode === 'original') {
        taskHandle?.cancel();
        if (question._count.practiceRecords > 0) {
            throw new Error('HAS_RESULTS');
        }
        const source = question.errorItem;
        if (!source) {
            throw new Error('SOURCE_DELETED');
        }
        if (!source.questionText?.trim()) {
            throw new Error('NO_QUESTION_TEXT');
        }
        const { count } = await prisma.examQuestion.updateMany({
            where: { id: questionId, practiceRecords: { none: {} } },
            data: {
                ...snapshotOriginalQuestion(source),
                mode: 'original',
                difficulty: null,
                printRegions: null,
                qrMarkers: null,
                error: null,
            },
        });
        if (count === 0) throw new Error('HAS_RESULTS');
        await refreshPaperStatus(paperId);
    } else {
        const questionText = question.questionText;
        if (question.status !== 'ready' || !questionText?.trim()) {
            taskHandle?.cancel();
            throw new Error('NO_QUESTION_TEXT');
        }
        const scope = question.errorItem?.subject ? resolveNotebookScope(question.errorItem.subject) : null;
        const subject = scope?.subject ? SUBJECT_DISPLAY_NAMES[scope.subject] : null;

        // 「重新解答」与「换一道题」同属试卷操作，用量记在 exam 名下（与额度扣减一致）
        const customQuestionTypes = await getActiveCustomQuestionTypes(userId);
        const result = await wrap('reanswer', async () => (await getAIService({ userId, kind: 'exam' })).reanswerQuestion(
            questionText, language, subject, undefined, question.errorItem?.gradeSemester, undefined,
            { questionType: question.questionType ?? question.errorItem?.questionType ?? null, customQuestionTypes }
        ));
        if (!result.answerText.trim() && !result.analysis.trim()) throw new Error('EMPTY_ANSWER');

        const data = { answerText: result.answerText, analysis: result.analysis };
        await runSerializedBatchTransaction(() => [
            prisma.examQuestion.update({ where: { id: questionId }, data }),
            // 已录入记录保存的是同一道题，解答快照一并更新
            prisma.practiceRecord.updateMany({ where: { examQuestionId: questionId }, data }),
        ]);
    }

    const updated = await prisma.examQuestion.findUnique({ where: { id: questionId }, select: REGENERATED_SELECT });
    logger.info({ paperId, questionId, mode }, 'Exam question regenerated');
    return updated!;
}
