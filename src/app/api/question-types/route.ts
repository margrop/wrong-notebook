import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { validationError } from "@/lib/api-errors";
import { serializeWrite } from "@/lib/db-write-queue";
import { createLogger } from "@/lib/logger";
import { NOTEBOOK_SUBJECTS } from "@/lib/notebook-scope";
import {
    CustomQuestionTypeNameConflictError,
    createCustomQuestionType,
    listCustomQuestionTypes,
} from "@/lib/question/custom-question-type-store";

const logger = createLogger('api:question-types');

const createSchema = z.object({
    nameZh: z.string().trim().min(1).max(30),
    nameEn: z.string().trim().max(60).nullish(),
    subjectKey: z.enum(NOTEBOOK_SUBJECTS).nullish(),
    instructions: z.string().max(2000).nullish(),
    isActive: z.boolean().optional(),
});

/** GET /api/question-types：当前用户的全部自定义题型（含停用项，前端按 isActive 过滤） */
export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    return NextResponse.json(await listCustomQuestionTypes(user.id));
});

/** POST /api/question-types：新建自定义题型，key 由服务端按用户顺序分配 */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) return validationError("Invalid request", parsed.error.issues);

    try {
        const type = await serializeWrite(() => createCustomQuestionType(user.id, parsed.data));
        logger.info({ userId: user.id, typeId: type.id, key: type.key }, 'Custom question type created');
        return NextResponse.json(type, { status: 201 });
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
