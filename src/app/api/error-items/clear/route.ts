import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { internalError } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";

const logger = createLogger('api:error-items:clear');

export const DELETE = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    try {
        // 清空自有数据：无错题本的自己的题，以及自己错题本中的全部题目（含成员录入的题）；
        // 成员录入到他人错题本的题归该错题本所有，不在此清空
        await prisma.errorItem.deleteMany({
            where: {
                OR: [
                    { userId: user.id, subjectId: null },
                    { subject: { userId: user.id } },
                ],
            },
        });

        return NextResponse.json({ message: "Error data cleared successfully" });
    } catch (error) {
        logger.error({ error }, 'Error clearing error data');
        return internalError("Failed to clear error data");
    }
});
