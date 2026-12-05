import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { withAdmin } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { internalError, notFound, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { STAGE_SUBJECTS, isNotebookStage, isNotebookSubject } from "@/lib/notebook-scope";
import { normalizeQuestionType } from "@/lib/question/question-type";

const logger = createLogger('api:question-banks:questions');

type RouteContext = { params: Promise<{ id: string }> };

/** 批量编辑题库题目：最多 100 题，只更新显式给出的字段；null 表示清空 */
const batchUpdateSchema = z.object({
    ids: z.array(z.string().trim().min(1)).min(1).max(100),
    grade: z.number().int().min(1).max(12).nullable().optional(),
    semester: z.enum(["上", "下"]).nullable().optional(),
    subjectKey: z.string().trim().max(50).nullable().optional(),
    questionType: z.string().trim().max(200).nullable().optional(),
    difficultyStars: z.number().int().min(1).max(5).nullable().optional(),
    source: z.string().trim().max(500).nullable().optional(),
    knowledgePoints: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
}).strict();

const UPDATE_FIELDS = ['grade', 'semester', 'subjectKey', 'questionType', 'difficultyStars', 'source', 'knowledgePoints'] as const;

/** PATCH /api/question-banks/:id/questions：批量编辑题库题目（仅管理员） */
export const PATCH = withAdmin(async (req: Request, { params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const parsed = batchUpdateSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError('Invalid batch question update', parsed.error.issues);
    const data = parsed.data;
    if (!UPDATE_FIELDS.some((field) => data[field] !== undefined)) {
        return validationError('No fields to update');
    }
    try {
        const bank = await prisma.questionBank.findUnique({
            where: { id },
            select: { id: true, stage: true },
        });
        if (!bank) return notFound('Bank not found');

        if (data.subjectKey !== undefined && data.subjectKey !== null) {
            const stage = isNotebookStage(bank.stage) ? bank.stage : null;
            if (!stage || !isNotebookSubject(data.subjectKey) || !STAGE_SUBJECTS[stage].includes(data.subjectKey)) {
                return validationError('Invalid subject for bank stage');
            }
        }

        const update: Prisma.BankQuestionUpdateManyMutationInput = {};
        if (data.grade !== undefined) update.grade = data.grade;
        if (data.semester !== undefined) update.semester = data.semester;
        if (data.subjectKey !== undefined) update.subjectKey = data.subjectKey;
        if (data.questionType !== undefined) {
            if (data.questionType === null) {
                update.questionType = null;
            } else {
                const normalized = normalizeQuestionType(data.questionType);
                if (!normalized) return validationError('Invalid question type');
                update.questionType = normalized;
            }
        }
        if (data.difficultyStars !== undefined) update.difficultyStars = data.difficultyStars;
        if (data.source !== undefined) update.source = data.source?.trim() || null;
        if (data.knowledgePoints !== undefined) update.knowledgePoints = JSON.stringify(data.knowledgePoints);

        const result = await prisma.bankQuestion.updateMany({
            where: { bankId: id, id: { in: data.ids } },
            data: update,
        });
        return NextResponse.json({ updated: result.count });
    } catch (error) {
        logger.error({ error }, 'Failed to batch update bank questions');
        return internalError('Failed to batch update bank questions');
    }
});

export const dynamic = 'force-dynamic';
