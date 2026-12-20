import { NextResponse } from "next/server";
import { z } from "zod";
import { badRequest, internalError, validationError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { getAppTimeZone } from "@/lib/config";
import { formatDateTime } from "@/lib/date-time";
import { MAX_EXAM_QUESTIONS, createExamPaperFromSources } from "@/lib/exam/exam";
import { createLogger } from "@/lib/logger";
import { findDueReviewPaperEntries } from "@/lib/review-due";

const logger = createLogger("api:review:paper");

const createReviewPaperSchema = z.object({
    count: z.number().int().min(1).max(MAX_EXAM_QUESTIONS).default(10),
    subjectId: z.string().trim().min(1).optional(),
    title: z.string().trim().max(100).optional(),
    language: z.enum(["zh", "en"]).optional(),
});

/**
 * POST /api/review/paper
 * 按「今日复习」到期顺序一键生成原题直出纸质复习卷（不消耗 AI 额度）。
 * 建卷本身不写入作答记录，也不推进复习计划；后续批改或手动录分后才会同步推进复习进度。
 */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = createReviewPaperSchema.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) {
            return validationError("Invalid review paper options", parsed.error.issues);
        }
        const { count, subjectId, language } = parsed.data;
        const timeZone = getAppTimeZone();
        const dueEntries = await findDueReviewPaperEntries(user.id, { subjectId, timeZone });
        if (dueEntries.length === 0) {
            return badRequest("NO_DUE_ITEMS");
        }

        const printable = dueEntries.filter((entry) => entry.hasQuestionText);
        const skippedNoTextCount = dueEntries.length - printable.length;
        if (printable.length === 0) {
            return badRequest("NO_PRINTABLE_DUE_ITEMS");
        }

        const selected = printable.slice(0, count);
        const subjectIds = Array.from(
            new Set(selected.map((entry) => entry.subjectId).filter((id): id is string => Boolean(id))),
        );
        const dateLabel = formatDateTime(new Date(), "yyyy-MM-dd HH:mm", timeZone);
        const defaultTitle = language === "en" ? `Today's Review ${dateLabel}` : `今日复习 ${dateLabel}`;
        const title = parsed.data.title || defaultTitle;

        const created = await createExamPaperFromSources({
            userId: user.id,
            mode: "original",
            title,
            scope: "all",
            difficulty: "original",
            requestedCount: selected.length,
            subjectIdsJson: JSON.stringify(subjectIds),
            tagNamesJson: null,
            sources: selected.map((entry) => ({
                id: entry.id,
                shortId: entry.shortId,
                questionType: entry.questionType,
            })),
            language,
            logLabel: "Review exam paper created",
        });

        return NextResponse.json(
            {
                id: created.id,
                title: created.title,
                requestedCount: created.requestedCount,
                questionCount: created._count.questions,
                skippedNoTextCount,
            },
            { status: 201 },
        );
    } catch (error) {
        logger.error({ error }, "Failed to create review paper");
        return internalError("Failed to create review paper", { error, scope: "api:review" });
    }
});
