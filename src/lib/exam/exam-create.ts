import "server-only";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { DEFAULT_FIGURE_ALIGN, DEFAULT_FIGURE_SCALE, normalizeFigureSource } from "@/lib/figure-scale";
import { composeBankQuestionText } from "@/lib/question-bank/import";
import { normalizeQuestionType } from "@/lib/question/question-type";
import { BANK_EXAM_SOURCE, PRACTICE_QUESTIONS_EXAM_SOURCE } from "@/lib/exam/exam-source-keys";
import { generateExamPaper } from "@/lib/exam/exam-generation";
import { ORIGINAL_SNAPSHOT_SELECT, snapshotOriginalQuestion } from "@/lib/exam/exam-results";
import type { ExamMode, ExamScope } from "@/lib/exam/exam-types";

const logger = createLogger('exam');

export interface CreateExamPaperFromSourcesArgs {
    userId: string;
    mode: ExamMode;
    title: string;
    scope: ExamScope;
    difficulty: string;
    requestedCount: number;
    subjectIdsJson: string;
    tagNamesJson: string | null;
    /** 选题来源 key；真题库来源按题库题目快照建卷 */
    sourceKey?: string;
    /** 选出的源题（original 模式要求题干非空已在选题时过滤） */
    sources: { id: string; shortId: string | null; questionType: string | null }[];
    language?: 'zh' | 'en';
    /** 后台触发的生成函数；测试可注入避免副作用。缺省 generateExamPaper */
    startGeneration?: (paperId: string, language: 'zh' | 'en') => void;
    /** 日志标签（缺省 'Exam paper created'） */
    logLabel?: string;
}

/**
 * 按选出的源题创建一份试卷：
 * - original 模式：查询原题快照并按抽题顺序建题，试卷立即可用；
 * - generate 模式：建待生成题目并通过 startGeneration 触发后台生成。
 * 返回创建结果（id/title/requestedCount/题目数），由调用方组装响应。
 */
export async function createExamPaperFromSources(args: CreateExamPaperFromSourcesArgs) {
    const { userId, mode, title, scope, difficulty, requestedCount, subjectIdsJson, tagNamesJson, sourceKey, sources, language } = args;
    const fromBank = sourceKey === BANK_EXAM_SOURCE;
    const fromPractice = sourceKey === PRACTICE_QUESTIONS_EXAM_SOURCE;
    let questionsCreate;
    let status: string | undefined;
    let difficultyValue: string = difficulty;
    if (mode === 'original') {
        if (fromBank) {
            // 真题库原题直出：题库题目没有错题记录，直接把题库快照写入试卷
            const bankItems = await prisma.bankQuestion.findMany({
                where: { id: { in: sources.map((s) => s.id) } },
                select: {
                    id: true,
                    externalId: true,
                    text: true,
                    material: true,
                    optionsJson: true,
                    answer: true,
                    analysis: true,
                    questionType: true,
                    figureSvg: true,
                },
            });
            const bankMap = new Map(bankItems.map((item) => [item.id, item]));
            const orderedBankItems = sources.map((s) => bankMap.get(s.id)!).filter(Boolean);
            questionsCreate = orderedBankItems.map((item, index) => ({
                order: index + 1,
                bankQuestionId: item.id,
                errorItemId: null,
                sourceShortId: item.externalId?.trim() || item.id.slice(0, 6),
                questionText: composeBankQuestionText(item),
                answerText: item.answer,
                analysis: item.analysis,
                figureSvg: item.figureSvg,
                figureImage: null,
                figureUploadImage: null,
                figureSource: normalizeFigureSource('svg', { svg: item.figureSvg }),
                figureScale: DEFAULT_FIGURE_SCALE,
                figureAlign: DEFAULT_FIGURE_ALIGN,
                answerSpacePx: null,
                questionType: normalizeQuestionType(item.questionType),
                status: 'ready' as const,
            }));
        } else if (fromPractice) {
            // 提升页变式题直出：不消耗 AI 额度，直接使用已保存的变式题内容，并保留 errorItemId 以便作答回填
            const practiceItems = await prisma.practiceQuestion.findMany({
                where: { id: { in: sources.map((s) => s.id) } },
                select: {
                    id: true,
                    errorItemId: true,
                    difficulty: true,
                    questionText: true,
                    answerText: true,
                    analysis: true,
                    figureSvg: true,
                    errorItem: { select: { shortId: true, questionType: true } },
                },
            });
            const practiceMap = new Map(practiceItems.map((item) => [item.id, item]));
            const orderedPracticeItems = sources.map((s) => practiceMap.get(s.id)!).filter(Boolean);
            questionsCreate = orderedPracticeItems.map((item, index) => ({
                order: index + 1,
                errorItemId: item.errorItemId,
                bankQuestionId: null,
                sourceShortId: item.errorItem?.shortId ?? item.id.slice(0, 6),
                mode: 'original',
                difficulty: item.difficulty,
                questionText: item.questionText,
                answerText: item.answerText,
                analysis: item.analysis,
                figureSvg: item.figureSvg,
                figureImage: null,
                figureUploadImage: null,
                figureSource: normalizeFigureSource('svg', { svg: item.figureSvg }),
                figureScale: DEFAULT_FIGURE_SCALE,
                figureAlign: DEFAULT_FIGURE_ALIGN,
                answerSpacePx: null,
                questionType: normalizeQuestionType(item.errorItem?.questionType ?? null),
                status: 'ready' as const,
            }));
        } else {
            // 错题原题直出：不消耗 AI 额度，直接复制原题快照
            const items = await prisma.errorItem.findMany({
                where: { id: { in: sources.map((s) => s.id) } },
                select: ORIGINAL_SNAPSHOT_SELECT,
            });
            // 按抽题顺序（sources）重排，保持 least_practiced / random 的优先级
            const itemMap = new Map(items.map((item) => [item.id, item]));
            const orderedItems = sources.map((s) => itemMap.get(s.id)!).filter(Boolean);
            questionsCreate = orderedItems.map((item, index) => ({
                order: index + 1,
                errorItemId: item.id,
                sourceShortId: item.shortId ?? item.id.slice(0, 6),
                ...snapshotOriginalQuestion(item),
            }));
        }
        status = 'ready';
        difficultyValue = 'original';
    } else {
        questionsCreate = sources.map((source, index) => ({
            order: index + 1,
            errorItemId: fromBank ? null : source.id,
            bankQuestionId: fromBank ? source.id : null,
            sourceShortId: source.shortId ?? source.id.slice(0, 6),
            questionType: normalizeQuestionType(source.questionType),
        }));
    }
    const paper = await prisma.examPaper.create({
        data: {
            userId,
            title,
            status,
            scope,
            difficulty: difficultyValue,
            mode,
            requestedCount,
            subjectIds: subjectIdsJson,
            tagNames: tagNamesJson,
            questions: { create: questionsCreate },
        },
        select: { id: true, title: true, requestedCount: true, _count: { select: { questions: true } } },
    });
    if (mode === 'generate') {
        const start = args.startGeneration ?? ((paperId: string, lang: 'zh' | 'en') => { void generateExamPaper(paperId, lang); });
        start(paper.id, language || 'zh');
    }
    logger.info({ paperId: paper.id, count: sources.length, requested: requestedCount, mode }, args.logLabel ?? 'Exam paper created');
    return paper;
}
