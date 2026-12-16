/**
 * 导入步骤：还原用户自定义题型。
 * 个人与合并导入归到当前账号；整站导入保留导出文件中的用户归属。
 * key 是错题 questionType 的引用值，优先按 key 复用；名称冲突时跳过，避免破坏已有题型。
 */

import { isNotebookSubject } from "@/lib/notebook-scope";
import { isCustomQuestionTypeKey } from "@/lib/question/custom-question-type";
import type { ImportContext } from "./types";

export async function importCustomQuestionTypes(ctx: ImportContext): Promise<void> {
    const { tx, user, importAll, normalized, stats } = ctx;
    for (const type of normalized.customQuestionTypes) {
        const targetUserId = importAll ? type.userId : user.id;
        const key = typeof type.key === "string" ? type.key.trim() : "";
        const nameZh = typeof type.nameZh === "string" ? type.nameZh.trim().slice(0, 30) : "";
        if (!isCustomQuestionTypeKey(key) || !nameZh) continue;

        const existingKey = await tx.customQuestionType.findFirst({
            where: { userId: targetUserId, key },
        });
        if (existingKey) continue;

        const existingName = await tx.customQuestionType.findFirst({
            where: { userId: targetUserId, nameZh },
        });
        if (existingName) continue;

        await tx.customQuestionType.create({
            data: {
                userId: targetUserId,
                key,
                nameZh,
                nameEn: typeof type.nameEn === "string" && type.nameEn.trim() ? type.nameEn.trim().slice(0, 60) : null,
                subjectKey: isNotebookSubject(type.subjectKey) ? type.subjectKey : null,
                instructions: typeof type.instructions === "string" && type.instructions.trim()
                    ? type.instructions.trim().slice(0, 2000)
                    : null,
                order: Number.isInteger(type.order) ? type.order : 0,
                isActive: type.isActive !== false,
            },
        });
        stats.customQuestionTypesCreated += 1;
    }
}
