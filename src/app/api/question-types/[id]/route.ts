import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { NOTEBOOK_SUBJECTS } from "@/lib/notebook-scope";
import {
    CustomQuestionTypeNameConflictError,
    deleteCustomQuestionType,
    updateCustomQuestionType,
} from "@/lib/question/custom-question-type-store";

const logger = createLogger('api:question-types:id');

const updateSchema = z.object({
    nameZh: z.string().trim().min(1).max(30).optional(),
    nameEn: z.string().trim().max(60).nullish(),
    subjectKey: z.enum(NOTEBOOK_SUBJECTS).nullish(),
    instructions: z.string().max(2000).nullish(),
    isActive: z.boolean().optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

/** PATCH /api/question-types/:id：修改名称、说明或启用状态；key 创建后不变 */
export const PATCH = withUser<RouteContext>(async (req: Request, ctx: AuthenticatedContext & RouteContext) => {
    const { user } = ctx;
    const { id } = await ctx.params;

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) return validationError("Invalid request", parsed.error.issues);

    try {
        const updated = await updateCustomQuestionType(user.id, id, parsed.data);
        if (!updated) return notFound("Question type not found");
        logger.info({ userId: user.id, typeId: id }, 'Custom question type updated');
        return NextResponse.json(updated);
    } catch (error) {
        if (error instanceof CustomQuestionTypeNameConflictError) {
            return validationError("Name already exists", [{ code: "duplicate_name", path: ["nameZh"], message: "Name already exists" }]);
        }
        const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
        if (code === "P2002") {
            return validationError("Name already exists", [{ code: "duplicate_name", path: ["nameZh"], message: "Name already exists" }]);
        }
        throw error;
    }
});

/** DELETE /api/question-types/:id：删除后历史题目保留 key，显示时回退原始 key */
export const DELETE = withUser<RouteContext>(async (_req: Request, ctx: AuthenticatedContext & RouteContext) => {
    const { user } = ctx;
    const { id } = await ctx.params;
    const deleted = await deleteCustomQuestionType(user.id, id);
    if (!deleted) return notFound("Question type not found");
    logger.info({ userId: user.id, typeId: id }, 'Custom question type deleted');
    return NextResponse.json({ ok: true });
});
