import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, notFound, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { PRACTICE_RESULTS, scheduleMasteryEvaluation } from "@/lib/mastery";
import { masteryLevelOf } from "@/lib/mastery-status";
import { MAX_FIGURE_SVG_LENGTH, sanitizeFigureSvg } from "@/lib/figure-svg";
import { canWriteNotebook, resolveErrorItemRole, subjectAccessSelect } from "@/lib/notebook-access";
import type { NotebookRole } from "@/lib/notebook-access";
import { parseSubQuestions, splitSubQuestions } from "@/lib/question/sub-questions";
import { deriveSubResultOutcome, missingSubQuestionIndexes, normalizeSubResults, serializeSubResults } from "@/lib/question/sub-results";
import type { SubQuestion } from "@/lib/question/sub-questions";
import type { SubQuestionResult } from "@/lib/question/sub-results";
import { syncErrorItemReviewSchedule } from "@/lib/review-due";

const logger = createLogger('api:practice:record');

const recordSchema = z.object({
    errorItemId: z.string().min(1).optional(),
    practiceQuestionId: z.string().min(1).optional(),
    result: z.enum(PRACTICE_RESULTS as [string, ...string[]]).optional(),
    isCorrect: z.boolean().nullable().optional(),
    subject: z.string().max(50).nullable().optional(),
    difficulty: z.string().max(20).nullable().optional(),
    questionText: z.string().max(20000).nullable().optional(),
    answerText: z.string().max(20000).nullable().optional(),
    analysis: z.string().max(50000).nullable().optional(),
    mistakeAnalysis: z.string().max(50000).nullable().optional(),
    figureSvg: z.string().max(MAX_FIGURE_SVG_LENGTH).nullable().optional(),
    // 逐小问结果：按 index 对应题干中的小问；提供时整题 result/isCorrect/score 由各小问汇总
    subResults: z.array(z.unknown()).max(10).optional(),
    // 本次作答的整题得分；有小问结果时以各小问得分之和为准
    score: z.number().min(0).max(1000).optional(),
    // manual：在错题详情中直接录入结果，不附带新题；review：在今日复习中按顺序作答
    source: z.enum(['practice', 'manual', 'review']).optional(),
    takenAt: z.string().datetime({ offset: true }).optional(),
});

async function handlePost(req: Request, { user }: AuthenticatedContext) {
    try {
        const parsed = recordSchema.safeParse(await req.json());
        if (!parsed.success) {
            return validationError("Invalid practice record", parsed.error.issues);
        }
        let errorItemId = parsed.data.errorItemId;
        const practiceQuestionId = parsed.data.practiceQuestionId;
        let { difficulty, questionText, answerText, analysis } = parsed.data;
        const mistakeAnalysis = parsed.data.mistakeAnalysis;
        let questionFigureSvg: string | null = null;
        let subject = parsed.data.subject;
        const source = parsed.data.source ?? 'practice';
        const figureSvg = sanitizeFigureSvg(parsed.data.figureSvg);
        // 兼容旧客户端只传 isCorrect 的情况
        let result = parsed.data.result
            ?? (parsed.data.isCorrect === true ? 'correct' : parsed.data.isCorrect === false ? 'wrong' : undefined);
        let score = parsed.data.score ?? null;
        // 关联原题的小问边界；有 practiceQuestionId 时按题目文字拆分，手动/复习时用错题已保存的小问
        let itemSubQuestions: SubQuestion[] = [];
        // 关联原题的共享角色；只读成员只记录自己的作答，不改写所有者的掌握度
        let itemRole: NotebookRole | null = null;

        const userId = user.id;

        // 历史题作答：校验题目归属，并从题目补齐原题、学科与难度
        if (practiceQuestionId) {
            const question = await prisma.practiceQuestion.findUnique({
                where: { id: practiceQuestionId },
                select: { userId: true, errorItemId: true, subject: true, difficulty: true, questionText: true, answerText: true, analysis: true, figureSvg: true },
            });
            if (!question || question.userId !== userId) {
                return notFound("Practice question not found");
            }
            if (errorItemId && question.errorItemId && errorItemId !== question.errorItemId) {
                return validationError("Practice question does not belong to this item", [{ code: 'mismatch', path: ['practiceQuestionId'], message: 'Mismatched error item' }]);
            }
            errorItemId ??= question.errorItemId ?? undefined;
            subject ??= question.subject;
            difficulty ??= question.difficulty;
            questionText ??= question.questionText;
            answerText ??= question.answerText;
            analysis ??= question.analysis;
            questionFigureSvg = sanitizeFigureSvg(question.figureSvg);
        }

        // 关联原题时校验访问角色，防止写入不可见的错题；只读共享成员也可记录自己的作答
        if (errorItemId) {
            const item = await prisma.errorItem.findUnique({
                where: { id: errorItemId },
                select: {
                    userId: true,
                    subjectId: true,
                    subQuestions: true,
                    subject: { select: { name: true, ...subjectAccessSelect(userId) } },
                },
            });
            const role = item ? resolveErrorItemRole(userId, item) : null;
            if (!item || !role) {
                return notFound("Item not found");
            }
            itemRole = role;
            subject ??= item.subject?.name ?? null;
            itemSubQuestions = parseSubQuestions(item.subQuestions);
        }

        // 小问边界：优先按本次记录的题目文字拆分（举一反三变式题），否则用错题已保存的小问（复习/手动录入）
        const subQuestions = questionText?.trim()
            ? splitSubQuestions(questionText, answerText)
            : itemSubQuestions;
        let subResults: SubQuestionResult[] = [];
        if (parsed.data.subResults && parsed.data.subResults.length > 0) {
            if (subQuestions.length === 0) {
                return validationError("Question has no sub questions", [{ code: 'no_sub_questions', path: ['subResults'], message: 'No sub questions to record' }]);
            }
            subResults = normalizeSubResults(parsed.data.subResults, subQuestions);
            const missing = missingSubQuestionIndexes(subResults, subQuestions);
            if (missing.length > 0) {
                return validationError("Each sub question needs a result", missing.map((index) => ({
                    code: 'missing_sub_result', path: ['subResults'], message: `Sub question ${index} has no result`,
                })));
            }
            const derived = deriveSubResultOutcome(subResults);
            result = derived.result;
            score = derived.score;
        }

        const isCorrect = result ? result === 'correct' : parsed.data.isCorrect;

        const record = await prisma.practiceRecord.create({
            data: {
                userId,
                subject,
                difficulty,
                isCorrect,
                ...(practiceQuestionId ? { practiceQuestionId } : {}),
                ...(errorItemId ? { errorItemId } : {}),
                ...((errorItemId || practiceQuestionId) ? {
                    result,
                    questionText,
                    answerText,
                    analysis,
                    mistakeAnalysis,
                    figureSvg: figureSvg ?? questionFigureSvg,
                    source,
                    ...(subResults.length > 0 ? { subResults: serializeSubResults(subResults), score } : (score !== null ? { score } : {})),
                } : {}),
                ...(parsed.data.takenAt ? { createdAt: new Date(parsed.data.takenAt) } : {}),
            },
        });

        // 只读共享成员只写自己的 PracticeRecord；掌握度属于错题本体，仅所有者与可编辑成员可更新
        if (errorItemId && result && canWriteNotebook(itemRole)) {
            if (source === 'review' && result === 'correct') {
                // 顺序复习中明确做对，直接标记为已掌握，不必等待后台评估
                await prisma.errorItem.update({
                    where: { id: errorItemId },
                    data: {
                        masteryProbability: 1,
                        masteryLevel: masteryLevelOf('mastered'),
                        masterySource: 'rule',
                        masteryReason: '顺序复习做对，标记为已掌握',
                        masteryEvaluatedAt: new Date(),
                    },
                });
            } else {
                await syncErrorItemReviewSchedule(errorItemId).catch(() => undefined);
                scheduleMasteryEvaluation([errorItemId]);
            }
        }

        return NextResponse.json(record);
    } catch (error) {
        logger.error({ error }, 'Error saving practice record');
        return internalError("Failed to save record", { error, scope: "api:practice" });
    }
}

export const POST = withUser(handlePost);
