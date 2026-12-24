import "server-only";

import { z } from "zod";
import type { User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { consumeAiQuota } from "@/lib/ai-quota";
import { getAppTimeZone } from "@/lib/config";
import { formatDateTime } from "@/lib/date-time";
import { PRACTICE_RESULTS, scheduleMasteryEvaluation } from "@/lib/mastery";
import { getWritableErrorItemIds } from "@/lib/notebook-access";
import type { MasteryStatus } from "@/lib/mastery-status";
import {
    createExamPaperFromSources,
    deriveScopeFromMasteryStatuses,
    generateExamPaper,
    isPaperGenerating,
    recordExamResults,
} from "@/lib/exam/exam";
import type { ExamLastResult, ExamMode, ExamPickRule, ExamScope } from "@/lib/exam/exam";
import { splitParallelSources } from "@/lib/exam/exam-parallel";
import { parseQuestionIdEntries } from "@/lib/exam/exam-question-ids";
import { DEFAULT_EXAM_SOURCE, getExamSourceProvider } from "@/lib/exam/exam-sources";
import { McpToolError, quotaRejectionError } from "./shared";

export interface CreateExamInput {
    subjectIds: string[];
    tagNames?: string[];
    paperLevelIds?: string[];
    questionTypes?: string[];
    itemSources?: string[];
    scope: ExamScope;
    masteryStatuses?: MasteryStatus[];
    count: number;
    pickRule?: ExamPickRule;
    lastResult?: ExamLastResult;
    balanceByTag?: boolean;
    difficulty?: string;
    mode?: ExamMode;
    title?: string;
    language?: 'zh' | 'en';
    source?: string;
    questionIds?: string[];
    parallel?: boolean;
}

export interface CreatedExamPaper {
    id: string;
    title: string;
    questionCount: number;
}

export interface CreateExamResult {
    papers: CreatedExamPaper[];
    requestedCount: number;
    warning?: string;
    error?: string;
}

/**
 * 按条件组卷：复用 Web 端选题来源、A/B 平行卷分配与试卷创建逻辑。
 * generate 模式消耗 exam 额度并后台生成新题；original 模式直接复制原题快照。
 * 源题不足、卷别非法、额度不足与 B 卷额度不足分别返回明确错误码。
 */
export async function createExam(user: User, input: CreateExamInput): Promise<CreateExamResult> {
    const subjectIds = [...new Set(input.subjectIds)];
    const notebooks = await prisma.subject.findMany({
        where: { id: { in: subjectIds }, userId: user.id },
        select: { id: true, name: true },
    });
    if (notebooks.length === 0) {
        throw new McpToolError('NO_SOURCE_ITEMS: no owned notebook matched subjectIds');
    }

    if (input.paperLevelIds && input.paperLevelIds.length > 0) {
        const validGroups = await prisma.paperGroup.count({
            where: { id: { in: input.paperLevelIds }, userId: user.id },
        });
        if (validGroups !== input.paperLevelIds.length) {
            throw new McpToolError('INVALID_PAPER_LEVEL: paper level group does not belong to this user');
        }
    }

    const idEntries = input.questionIds && input.questionIds.length > 0
        ? parseQuestionIdEntries(input.questionIds)
        : [];
    const requestedCount = idEntries.length > 0 ? idEntries.length : input.count;
    const source = input.source ?? DEFAULT_EXAM_SOURCE;
    const provider = getExamSourceProvider(source);
    if (!provider) {
        throw new McpToolError(`INVALID_SOURCE: unknown exam source "${source}"`);
    }

    const mode = input.mode ?? 'generate';
    const parallel = input.parallel === true;
    const sources = await provider.select(user.id, {
        subjectIds: notebooks.map((notebook) => notebook.id),
        tagNames: input.tagNames,
        paperLevelIds: input.paperLevelIds,
        questionTypes: input.questionTypes,
        itemSources: input.itemSources,
        scope: input.masteryStatuses !== undefined ? deriveScopeFromMasteryStatuses(input.masteryStatuses) : input.scope,
        masteryStatuses: input.masteryStatuses,
        count: idEntries.length > 0 ? idEntries.length : parallel ? input.count * 2 : input.count,
        pickRule: input.pickRule,
        requireQuestionText: mode === 'original',
        source,
        difficulty: mode === 'generate' ? input.difficulty : undefined,
        lastResult: input.lastResult,
        balanceByTag: input.balanceByTag,
        questionIds: input.questionIds,
    });
    if (sources.length === 0) {
        throw new McpToolError('NO_SOURCE_ITEMS: no question matched the selection');
    }

    const baseTitle = input.title
        || `${notebooks.map((notebook) => notebook.name).join('、')} ${formatDateTime(new Date(), 'yyyy-MM-dd HH:mm', getAppTimeZone())}`;
    const buildPaperArgs = (title: string, selectedSources: typeof sources): Parameters<typeof createExamPaperFromSources>[0] => ({
        userId: user.id,
        mode,
        title,
        scope: input.masteryStatuses !== undefined ? deriveScopeFromMasteryStatuses(input.masteryStatuses) : input.scope,
        difficulty: input.difficulty ?? 'medium',
        requestedCount,
        subjectIdsJson: JSON.stringify(notebooks.map((notebook) => notebook.id)),
        tagNamesJson: input.tagNames && input.tagNames.length > 0 ? JSON.stringify(input.tagNames) : null,
        sourceKey: source,
        sources: selectedSources,
        language: input.language,
    });

    const papers: CreatedExamPaper[] = [];
    let warning: string | undefined;
    let error: string | undefined;

    if (parallel) {
        const suffixA = input.language === 'en' ? ' (Paper A)' : '（A 卷）';
        const suffixB = input.language === 'en' ? ' (Paper B)' : '（B 卷）';
        const split = splitParallelSources(sources, input.count);
        warning = split.warning ?? undefined;

        if (mode === 'generate') {
            if (!input.difficulty) {
                throw new McpToolError('DIFFICULTY_REQUIRED: difficulty is required for generate mode');
            }
            const limitedA = await consumeAiQuota(user, 'exam');
            if (limitedA) throw await quotaRejectionError(limitedA);
            const createdA = await createExamPaperFromSources({
                ...buildPaperArgs(baseTitle + suffixA, split.paperA),
                logLabel: 'MCP parallel exam paper A created',
            });
            papers.push({
                id: createdA.id,
                title: createdA.title,
                questionCount: createdA._count.questions,
            });

            const limitedB = await consumeAiQuota(user, 'exam');
            if (limitedB) {
                error = 'PARALLEL_B_QUOTA_EXCEEDED';
            } else if (split.paperB.length > 0) {
                const createdB = await createExamPaperFromSources({
                    ...buildPaperArgs(baseTitle + suffixB, split.paperB),
                    logLabel: 'MCP parallel exam paper B created',
                });
                papers.push({
                    id: createdB.id,
                    title: createdB.title,
                    questionCount: createdB._count.questions,
                });
            }
        } else {
            const createdA = await createExamPaperFromSources({
                ...buildPaperArgs(baseTitle + suffixA, split.paperA),
                logLabel: 'MCP parallel original exam paper A created',
            });
            papers.push({
                id: createdA.id,
                title: createdA.title,
                questionCount: createdA._count.questions,
            });
            if (split.paperB.length > 0) {
                const createdB = await createExamPaperFromSources({
                    ...buildPaperArgs(baseTitle + suffixB, split.paperB),
                    logLabel: 'MCP parallel original exam paper B created',
                });
                papers.push({
                    id: createdB.id,
                    title: createdB.title,
                    questionCount: createdB._count.questions,
                });
            }
        }
    } else if (mode === 'original') {
        const paper = await createExamPaperFromSources({
            ...buildPaperArgs(baseTitle, sources),
            logLabel: 'MCP original exam paper created',
        });
        papers.push({ id: paper.id, title: paper.title, questionCount: paper._count.questions });
    } else {
        if (!input.difficulty) {
            throw new McpToolError('DIFFICULTY_REQUIRED: difficulty is required for generate mode');
        }
        const limited = await consumeAiQuota(user, 'exam');
        if (limited) throw await quotaRejectionError(limited);
        const paper = await createExamPaperFromSources(buildPaperArgs(baseTitle, sources));
        papers.push({ id: paper.id, title: paper.title, questionCount: paper._count.questions });
    }

    return {
        papers,
        requestedCount,
        ...(warning ? { warning } : {}),
        ...(error ? { error } : {}),
    };
}

export interface GetExamInput {
    id: string;
}

/** 查询一份试卷的题目与批改进度；服务重启中断的后台生成会在查看时自动续上 */
export async function getExam(userId: string, input: GetExamInput) {
    const paper = await prisma.examPaper.findUnique({
        where: { id: input.id },
        select: {
            id: true,
            userId: true,
            title: true,
            status: true,
            scope: true,
            difficulty: true,
            mode: true,
            requestedCount: true,
            groupByType: true,
            resultsRecordedAt: true,
            createdAt: true,
            questions: {
                orderBy: { order: 'asc' },
                select: {
                    id: true,
                    order: true,
                    status: true,
                    sourceShortId: true,
                    errorItemId: true,
                    questionText: true,
                    answerText: true,
                    analysis: true,
                    score: true,
                    questionType: true,
                    errorItem: { select: { id: true, shortId: true, seqNo: true, subject: { select: { name: true } } } },
                    practiceRecords: {
                        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                        select: { id: true, result: true, createdAt: true },
                    },
                },
            },
        },
    });
    if (!paper || paper.userId !== userId) {
        throw new McpToolError(`EXAM_NOT_FOUND: paper "${input.id}" not found for this user`);
    }

    if (paper.status === 'generating' && !isPaperGenerating(paper.id)) {
        void generateExamPaper(paper.id);
    }

    const { userId: _userId, questions, ...rest } = paper;
    const ready = questions.filter((question) => question.status === 'ready');
    return {
        paper: rest,
        questions: questions.map(({ errorItem, practiceRecords, ...question }) => ({
            ...question,
            notebookName: errorItem?.subject?.name ?? null,
            sourceSeqNo: errorItem?.seqNo ?? null,
            attempts: practiceRecords,
        })),
        gradedCount: ready.filter((question) => question.practiceRecords.length > 0).length,
        totalCount: ready.length,
    };
}

const examResultsSchema = z.object({
    paperId: z.string().min(1),
    takenAt: z.string().datetime({ offset: true }).optional(),
    results: z.array(z.object({
        questionId: z.string().min(1),
        result: z.enum(PRACTICE_RESULTS as ['correct', 'wrong', 'not_attempted']).nullable(),
    })).min(1).max(100),
});

export type RecordExamResultsInput = z.input<typeof examResultsSchema>;

/** 录入一次试卷结果，写入原题的举一反三记录并触发掌握概率重新评估 */
export async function recordExamResultsForUser(user: User, input: RecordExamResultsInput) {
    const parsed = examResultsSchema.safeParse(input);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new McpToolError(`Invalid exam results: ${issue?.message ?? 'unknown error'}`);
    }

    const takenAt = parsed.data.takenAt ? new Date(parsed.data.takenAt) : new Date();
    try {
        const affected = await recordExamResults(parsed.data.paperId, user.id, takenAt, parsed.data.results);
        // 只读或被移除成员录分时不得覆写共享错题本所有者的掌握度
        const writableAffected = await getWritableErrorItemIds(user.id, affected);
        if (writableAffected.length > 0) scheduleMasteryEvaluation(writableAffected);
        return { affectedCount: affected.length, affectedIds: affected };
    } catch (error) {
        if (error instanceof Error && error.message === 'EXAM_NOT_FOUND') {
            throw new McpToolError(`EXAM_NOT_FOUND: paper "${parsed.data.paperId}" not found for this user`);
        }
        throw error;
    }
}
