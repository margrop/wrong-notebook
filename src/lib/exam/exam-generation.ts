import "server-only";

import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import type { DifficultyLevel } from "@/lib/ai/types";
import { createLogger } from "@/lib/logger";
import { startBackgroundTask } from "@/lib/background-tasks";
import { normalizeFigureSource } from "@/lib/figure-scale";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { bankQuestionGradeSemester, composeBankQuestionText } from "@/lib/question-bank/import";
import { parseTagNames } from "@/lib/exam/exam-selection";
import { summarizePaperStatus } from "@/lib/exam/exam-status";
import type { BackgroundTaskHandle } from "@/lib/background-tasks";

const logger = createLogger('exam');

// 同时生成的题目数
const GENERATION_CONCURRENCY = 3;


async function generateQuestion(userId: string, questionId: string, difficulty: DifficultyLevel, language: 'zh' | 'en'): Promise<void> {
    const question = await prisma.examQuestion.findUnique({
        where: { id: questionId },
        select: {
            bankQuestionId: true,
            errorItem: {
                select: {
                    questionText: true,
                    knowledgePoints: true,
                    gradeSemester: true,
                    figureSvg: true,
                    figureImage: true,
                    figureUploadImage: true,
                    figureSource: true,
                    questionType: true,
                    tags: { select: { name: true } },
                },
            },
        },
    });
    // 来源可能是错题，也可能是真题库题目；题库题目删除后按来源缺失处理，已生成的题不受影响
    let sourceText = '';
    let tagNames: string[] = [];
    let gradeSemester: string | null = null;
    let sourceFigureSvg: string | null = null;
    let figureImage: string | null = null;
    let figureUploadImage: string | null = null;
    let figureSource: string = 'svg';
    let sourceQuestionType: string | null = null;
    if (question?.errorItem) {
        sourceText = question.errorItem.questionText || '';
        tagNames = parseTagNames(question.errorItem);
        gradeSemester = question.errorItem.gradeSemester;
        sourceFigureSvg = question.errorItem.figureSvg;
        figureImage = question.errorItem.figureImage;
        figureUploadImage = question.errorItem.figureUploadImage;
        figureSource = question.errorItem.figureSource;
        sourceQuestionType = question.errorItem.questionType;
    } else if (question?.bankQuestionId) {
        const bankQuestion = await prisma.bankQuestion.findUnique({
            where: { id: question.bankQuestionId },
            select: {
                text: true,
                material: true,
                optionsJson: true,
                knowledgePoints: true,
                grade: true,
                semester: true,
                figureSvg: true,
                questionType: true,
            },
        });
        if (!bankQuestion) {
            await prisma.examQuestion.update({ where: { id: questionId }, data: { status: 'failed', error: 'SOURCE_DELETED' } });
            return;
        }
        sourceText = composeBankQuestionText(bankQuestion);
        tagNames = parseTagNames({ tags: [], knowledgePoints: bankQuestion.knowledgePoints });
        gradeSemester = bankQuestionGradeSemester(bankQuestion);
        sourceFigureSvg = bankQuestion.figureSvg;
        sourceQuestionType = bankQuestion.questionType;
    } else {
        await prisma.examQuestion.update({ where: { id: questionId }, data: { status: 'failed', error: 'SOURCE_DELETED' } });
        return;
    }

    try {
        const ai = await getAIService({ userId, kind: 'exam' });
        const questionType = normalizeQuestionType(sourceQuestionType);
        const generated = await ai.generateSimilarQuestion(
            sourceText,
            tagNames,
            language,
            difficulty,
            gradeSemester,
            sourceFigureSvg,
            questionType
        );
        await prisma.examQuestion.update({
            where: { id: questionId },
            data: {
                status: 'ready',
                questionText: generated.questionText,
                answerText: generated.answerText,
                analysis: generated.analysis,
                figureSvg: generated.figureSvg ?? null,
                // 保留来源错题的原图与上传配图快照：AI 没画出新图时回退显示，也可在试卷中切换来源
                figureImage,
                figureUploadImage,
                figureSource: generated.figureSvg ? 'svg' : normalizeFigureSource(figureSource, {
                    image: figureImage,
                    upload: figureUploadImage,
                }),
                ...(questionType ? { questionType } : {}),
                error: null,
            },
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.warn({ questionId, error: message }, 'Exam question generation failed');
        await prisma.examQuestion.update({ where: { id: questionId }, data: { status: 'failed', error: message.slice(0, 200) } });
    }
}


const runningPapers = new Set<string>();

/**
 * 生成试卷中尚未成功的题目（新建试卷、重试失败题目、服务重启后续生成均调用此函数）
 * 原题直出（mode=original）的试卷不需要 AI 生成，直接跳过。
 *
 * taskHandle 为路由层用 reserveBackgroundTask 预占的句柄（按 target 防重复），
 * 仅在 /api/exams/:id/retry 路由传入；内部用它登记后台任务进度并自动 succeed/fail。
 */
export async function generateExamPaper(paperId: string, language: 'zh' | 'en' = 'zh', taskHandle?: BackgroundTaskHandle): Promise<void> {
    if (runningPapers.has(paperId)) {
        taskHandle?.cancel();
        return;
    }
    runningPapers.add(paperId);
    let task: BackgroundTaskHandle | null = null;
    try {
        const paper = await prisma.examPaper.findUnique({
            where: { id: paperId },
            select: { userId: true, title: true, difficulty: true, mode: true, questions: { where: { status: { not: 'ready' } }, select: { id: true } } },
        });
        if (!paper) {
            taskHandle?.cancel();
            return;
        }
        // 原题直出：题目创建时即为 ready，无需 AI 生成
        if (paper.mode === 'original') {
            taskHandle?.cancel();
            return;
        }

        const queue = paper.questions.map((question) => question.id);
        const total = queue.length;
        let done = 0;
        if (taskHandle) {
            task = taskHandle;
            if (total > 0) task.setProgress(0, total);
        } else if (total > 0) {
            task = startBackgroundTask({ userId: paper.userId, kind: 'exam', subject: paper.title, link: `/exams/${paperId}`, total });
        }
        if (queue.length > 0) {
            await prisma.examQuestion.updateMany({ where: { id: { in: queue } }, data: { status: 'pending', error: null } });
            await prisma.examPaper.update({ where: { id: paperId }, data: { status: 'generating' } });
        }
        const worker = async () => {
            while (queue.length > 0) {
                await generateQuestion(paper.userId, queue.shift()!, paper.difficulty as DifficultyLevel, language);
                task?.setProgress(++done, total);
            }
        };
        await Promise.all(Array.from({ length: Math.min(GENERATION_CONCURRENCY, queue.length) }, worker));

        const questions = await prisma.examQuestion.findMany({ where: { paperId }, select: { status: true } });
        const paperStatus = summarizePaperStatus(questions.map((question) => question.status));
        await prisma.examPaper.update({ where: { id: paperId }, data: { status: paperStatus } });
        task?.setProgress(done, total, questions.filter((question) => question.status === 'failed').length);
        if (paperStatus === 'failed') task?.fail('ALL_FAILED');
        else task?.succeed();
    } catch (error) {
        logger.error({ paperId, error }, 'Exam paper generation failed');
        task?.fail(error);
    } finally {
        runningPapers.delete(paperId);
    }
}

/** 是否正在本进程中生成（用于识别服务重启后中断的试卷） */
export function isPaperGenerating(paperId: string): boolean {
    return runningPapers.has(paperId);
}
