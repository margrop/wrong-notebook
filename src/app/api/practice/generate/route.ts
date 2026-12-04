import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { getAIService } from "@/lib/ai";
import { badRequest, notFound, internalError, taskAlreadyRunning } from "@/lib/api-errors";
import { generatePracticeSchema } from "@/lib/schemas/practice";
import { createLogger } from "@/lib/logger";
import { describeQuestion, findRunningTask, reserveBackgroundTask, runReservedTask } from "@/lib/background-tasks";
import { runSerializedTransaction, serializeWrite } from "@/lib/db-write-queue";
import { parseLastPractice, serializeLastPractice } from "@/lib/last-practice";
import type { LastPractice } from "@/lib/last-practice";
import { consumeAiQuota } from "@/lib/ai-quota";
import { errorItemAccessSelect, resolveErrorItemRole, subjectAccessSelect } from "@/lib/notebook-access";
import { selectBankQuestion } from "@/lib/question-bank/selection";
import { withRecoverableResponse } from "@/lib/recoverable-response";

const logger = createLogger('api:practice:generate');

const DIFFICULTIES = ['easy', 'medium', 'hard', 'harder'] as const;

/**
 * GET /api/practice/generate?errorItemId=xxx
 * 读取该错题最近一次生成的举一反三题目，没有时返回 { practice: null }
 */
async function handleGet(req: Request, { user }: AuthenticatedContext) {
    try {
        const errorItemId = new URL(req.url).searchParams.get("errorItemId");
        if (!errorItemId) {
            return notFound("Item not found");
        }

        const item = await prisma.errorItem.findUnique({
            where: { id: errorItemId },
            select: { ...errorItemAccessSelect(user.id), lastPractice: true },
        });
        // 共享错题本按角色判断可访问性；只读成员也可读取，被移除成员不可
        if (!item || !resolveErrorItemRole(user.id, item)) {
            return notFound("Item not found");
        }

        return NextResponse.json({ practice: parseLastPractice(item.lastPractice) });
    } catch (error) {
        logger.error({ error }, 'Error reading practice');
        return internalError("Failed to read practice question");
    }
}

export const GET = withUser(handleGet);

async function handlePostInner(req: Request, { user }: AuthenticatedContext) {
    try {
        const parsed = generatePracticeSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return badRequest("errorItemId is required");
        }
        const { errorItemId, language, difficulty, source, bankId } = parsed.data;

        const errorItemWithSubject = await prisma.errorItem.findUnique({
            where: { id: errorItemId },
            include: {
                subject: { select: { name: true, stage: true, subjectKey: true, ...subjectAccessSelect(user.id) } },
                tags: { select: { name: true } },
            }
        });

        // 按错题本归属与共享角色判断可访问性；被移除成员不能继续基于该题生成变式
        if (!errorItemWithSubject || !resolveErrorItemRole(user.id, errorItemWithSubject)) {
            return notFound("Item not found");
        }

        let tags: string[] = Array.isArray(errorItemWithSubject.tags) ? errorItemWithSubject.tags.map((tag) => tag.name) : [];
        if (tags.length === 0) {
            try {
                const parsedTags: unknown = JSON.parse(errorItemWithSubject.knowledgePoints || "[]");
                tags = Array.isArray(parsedTags) ? parsedTags.filter((tag): tag is string => typeof tag === 'string') : [];
            } catch {
                tags = [];
            }
        }

        // 按目标防重复：同一错题同一时刻只允许一个「举一反三」任务（reserve 失败返回 409、不扣额度、不调用 AI）
        const target = `error-item:${errorItemId}:practice`;
        const handle = reserveBackgroundTask({
            userId: user.id,
            kind: 'practice',
            subject: describeQuestion(errorItemWithSubject),
            link: `/error-items/${errorItemId}`,
            target,
        });
        if (!handle) {
            return taskAlreadyRunning(findRunningTask(user.id, target) ?? { id: '', kind: 'practice', startedAt: '', target });
        }

        const selectionInput = {
            errorItem: {
                id: errorItemWithSubject.id,
                questionText: errorItemWithSubject.questionText,
                subject: errorItemWithSubject.subject
                    ? {
                        name: errorItemWithSubject.subject.name,
                        stage: errorItemWithSubject.subject.stage,
                        subjectKey: errorItemWithSubject.subject.subjectKey,
                    }
                    : null,
            },
            tagNames: tags,
            difficulty: difficulty ?? 'medium',
            bankId: bankId ?? null,
        };

        let practiceQuestion;
        if (source === 'bank') {
            // 真题库选题不调用 AI、不消耗额度
            const selected = await runReservedTask(handle, () => selectBankQuestion(selectionInput));
            if (!selected) {
                handle.cancel();
                return badRequest('BANK_NO_MATCH');
            }
            practiceQuestion = selected.question;
        } else if (source === 'bankVariant') {
            // 先按知识点选题库题目，再让 AI 以该题为原题生成变式题：选题失败时不扣额度
            const outcome = await runReservedTask(handle, async () => {
                const selected = await selectBankQuestion(selectionInput);
                if (!selected) {
                    handle.cancel();
                    return { kind: 'no-match' as const };
                }
                const limited = await serializeWrite(() => consumeAiQuota(user, 'practice'));
                if (limited) {
                    handle.cancel();
                    return { kind: 'limited' as const, limited };
                }
                const aiService = await getAIService({ userId: user.id, kind: 'practice' });
                const similarQuestion = await aiService.generateSimilarQuestion(
                    selected.question.questionText,
                    selected.question.knowledgePoints.length > 0 ? selected.question.knowledgePoints : tags,
                    language,
                    difficulty || 'medium',
                    selected.question.gradeSemester,
                    selected.question.figureSvg
                );
                similarQuestion.subject = selected.question.subject;
                return { kind: 'ok' as const, question: similarQuestion };
            });
            if (outcome.kind === 'no-match') return badRequest('BANK_NO_MATCH');
            if (outcome.kind === 'limited') return outcome.limited;
            practiceQuestion = outcome.question;
        } else {
            const limited = await serializeWrite(() => consumeAiQuota(user, 'practice'));
            if (limited) {
                handle.cancel();
                return limited;
            }

            const aiService = await getAIService({ userId: user.id, kind: 'practice' });
            const similarQuestion = await runReservedTask(handle, () =>
                aiService.generateSimilarQuestion(
                    errorItemWithSubject.questionText || "",
                    tags,
                    language,
                    difficulty || 'medium',
                    errorItemWithSubject.gradeSemester,
                    errorItemWithSubject.figureSvg
                )
            );

            // Inject the subject from the database with type safety
            const validSubjects = ["数学", "科学", "物理", "化学", "生物", "英语", "语文", "历史", "地理", "政治", "其他"] as const;
            const subjectName = errorItemWithSubject.subject?.name || "其他";
            similarQuestion.subject = (validSubjects as readonly string[]).includes(subjectName) ? subjectName as typeof validSubjects[number] : "其他";
            practiceQuestion = similarQuestion;
        }

        // 暂存本次生成结果，下次进入练习页直接显示；写入失败不影响本次返回
        const lastPractice: LastPractice = {
            questionText: practiceQuestion.questionText,
            answerText: practiceQuestion.answerText,
            analysis: practiceQuestion.analysis,
            subject: practiceQuestion.subject,
            figureSvg: practiceQuestion.figureSvg ?? null,
            difficulty: DIFFICULTIES.find(d => d === difficulty) ?? 'medium',
            source: source === 'bank' ? 'bank' : source === 'bankVariant' ? 'bankVariant' : 'ai',
            generatedAt: new Date().toISOString(),
        };
        // 每次生成都新增一条历史题，并同步暂存字段供旧版页面直接显示；写入失败时明确返回 saved: false
        let practiceQuestionId: string | null = null;
        let saved = false;
        try {
            const created = await runSerializedTransaction(async (tx) => {
                const question = await tx.practiceQuestion.create({
                    data: {
                        userId: user.id,
                        errorItemId,
                        subject: lastPractice.subject ?? null,
                        difficulty: lastPractice.difficulty,
                        source: lastPractice.source ?? 'ai',
                        questionText: lastPractice.questionText,
                        answerText: lastPractice.answerText,
                        analysis: lastPractice.analysis,
                        figureSvg: lastPractice.figureSvg ?? null,
                        generatedAt: new Date(lastPractice.generatedAt),
                    },
                });
                await tx.errorItem.update({
                    where: { id: errorItemId },
                    data: { lastPractice: serializeLastPractice(lastPractice) },
                });
                return question;
            });
            practiceQuestionId = created.id;
            saved = true;
        } catch (error) {
            logger.warn({ error, errorItemId }, 'Failed to persist generated practice question');
        }

        return NextResponse.json({
            ...practiceQuestion,
            difficulty: lastPractice.difficulty,
            source: lastPractice.source,
            generatedAt: lastPractice.generatedAt,
            practiceQuestionId,
            saved,
        });
    } catch (error) {
        logger.error({ error }, 'Error generating practice');
        const errorMessage = error instanceof Error ? error.message : "Failed to generate practice question";
        return internalError(errorMessage, { error, scope: "api:practice" });
    }
}

/** 耗时 AI 请求：浏览器中断连接后，前端可通过 /api/requests/:id 取回响应 */
export const POST = withRecoverableResponse(withUser(handlePostInner));
