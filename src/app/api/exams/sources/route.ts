import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { accessibleSubjectWhere } from "@/lib/notebook-access";
import { BANK_EXAM_SOURCE, ERROR_ITEMS_EXAM_SOURCE } from "@/lib/exam/exam-source-keys";
import { buildBankScopeConditions } from "@/lib/exam/exam-source-bank";
import { DEFAULT_EXAM_SOURCE, getExamSourceProvider } from "@/lib/exam/exam-sources";

const logger = createLogger("api:exams:sources");

const MAX_SUBJECT_IDS = 50;

type SourceCountRow = { source: string | null; _count: { id: number } };

/** 将 Prisma groupBy 结果汇总为按题数倒序排列的可用来源与未设置题数 */
function aggregateSourceRows(rows: SourceCountRow[]) {
    const items: { source: string; count: number }[] = [];
    let unsetCount = 0;
    for (const row of rows) {
        if (typeof row.source === "string" && row.source.trim().length > 0) {
            items.push({ source: row.source, count: row._count.id });
        } else {
            unsetCount += row._count.id;
        }
    }
    items.sort((a, b) => b.count - a.count || a.source.localeCompare(b.source, "zh-CN"));
    return { items, unsetCount };
}

/**
 * GET /api/exams/sources
 * 返回所选错题本（或对应真题库范围）内可用的题目来源列表与未设置来源的题数，供组卷条件多选。
 */
export const GET = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const { searchParams } = new URL(req.url);
        const subjectIds = [...new Set(
            searchParams
                .getAll("subjectIds")
                .flatMap((value) => value.split(","))
                .map((value) => value.trim())
                .filter(Boolean)
        )];
        if (subjectIds.length > MAX_SUBJECT_IDS) {
            return badRequest("Too many subjectIds");
        }
        const source = searchParams.get("source")?.trim() || DEFAULT_EXAM_SOURCE;
        if (!getExamSourceProvider(source)) {
            return badRequest("Unknown exam source");
        }
        if (subjectIds.length === 0) {
            return NextResponse.json({ items: [], unsetCount: 0 });
        }

        const notebooks = await prisma.subject.findMany({
            where: { id: { in: subjectIds }, ...accessibleSubjectWhere(user.id) },
            select: { id: true, userId: true, stage: true, subjectKey: true },
        });
        if (notebooks.length === 0) {
            return NextResponse.json({ items: [], unsetCount: 0 });
        }

        if (source === BANK_EXAM_SOURCE) {
            const grades = [...new Set(
                searchParams
                    .getAll("grades")
                    .flatMap((value) => value.split(","))
                    .map((value) => Number.parseInt(value.trim(), 10))
                    .filter((grade) => Number.isInteger(grade) && grade >= 1 && grade <= 12)
            )];
            const bankWhere: Prisma.BankQuestionWhereInput = { OR: buildBankScopeConditions(notebooks) };
            if (grades.length > 0) {
                bankWhere.grade = { in: grades };
            }
            const rows = await prisma.bankQuestion.groupBy({
                by: ["source"],
                where: bankWhere,
                _count: { id: true },
            });
            return NextResponse.json(aggregateSourceRows(rows));
        }

        if (source === ERROR_ITEMS_EXAM_SOURCE) {
            const sharedSubjectIds = notebooks
                .filter((notebook) => typeof notebook.userId === "string" && notebook.userId !== user.id)
                .map((notebook) => notebook.id);
            const where: Prisma.ErrorItemWhereInput = {
                ...(sharedSubjectIds.length > 0
                    ? { OR: [{ userId: user.id }, { subjectId: { in: sharedSubjectIds } }] }
                    : { userId: user.id }),
                subjectId: { in: notebooks.map((notebook) => notebook.id) },
                shortId: { not: null },
            };
            const rows = await prisma.errorItem.groupBy({
                by: ["source"],
                where,
                _count: { id: true },
            });
            return NextResponse.json(aggregateSourceRows(rows));
        }

        return NextResponse.json({ items: [], unsetCount: 0 });
    } catch (error) {
        logger.error({ error }, "Error listing exam item sources");
        return internalError("Failed to list exam item sources", { error, scope: "api:exams.sources" });
    }
});
