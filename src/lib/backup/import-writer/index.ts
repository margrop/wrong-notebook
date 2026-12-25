/**
 * 备份导入的写库侧入口：在事务内按 import-parser 规范化后的数据完成全部写入与 ID 映射，
 * 返回导入统计。按实体拆分为各步骤函数，此处只负责创建上下文并按顺序调用。
 */
import { scheduleMasteryEvaluation } from "@/lib/mastery";
import { createImportContext } from "./types";
import type { ImportWriterOptions, ImportWriterResult } from "./types";
import { importPreferences, importSubjects } from "./subjects";
import { importNotebookShares } from "./notebook-shares";
import { importCustomQuestionTypes } from "./custom-question-types";
import { importSystemTags, importCustomTags, preloadErrorItemTags } from "./tags";
import { importQuestionBanks } from "./banks";
import { importPaperGroups, importErrorItems } from "./error-items";
import { importReviewSchedules, importExamPapers } from "./exams";
import { importPracticeRecords, syncMasteryThreshold } from "./practice";
import { importPracticeQuestions } from "./practice-questions";
import { importRegisteredExtensions } from "./misc";

export { createImportContext } from "./types";
export type { ImportStats, ImportContext, ImportWriterOptions, ImportWriterResult } from "./types";
export {
    BATCH_IMPORT_THRESHOLD,
    DEFAULT_IMPORT_BATCH_SIZE,
    importBackupDataInBatches,
} from "./batched";
export type { BatchedImportOptions } from "./batched";

/** 在单个事务内完成全部写库；调用方负责事务包裹与提交 */
export async function importBackupData(options: ImportWriterOptions): Promise<ImportWriterResult> {
    const ctx = createImportContext(options);

    // 0-1. 偏好设置与学科（错题本）
    await importPreferences(ctx);
    await importSubjects(ctx);
    await importNotebookShares(ctx);
    // 0.2 自定义题型：错题的 questionType key 依赖这些名称还原
    await importCustomQuestionTypes(ctx);
    // 2-4. 系统标签、自定义标签与错题标签预加载
    await importSystemTags(ctx);
    await importCustomTags(ctx);
    await preloadErrorItemTags(ctx);
    // 4. 卷别分组与错题
    await importPaperGroups(ctx);
    await importErrorItems(ctx);
    // 4.1 真题库与题目（独立于错题本）
    await importQuestionBanks(ctx);
    // 4.2 智能练习生成题（练习记录会引用）
    await importPracticeQuestions(ctx);
    // 5-6. 复习计划与试卷
    await importReviewSchedules(ctx);
    await importExamPapers(ctx);
    // 7、9. 练习记录与掌握阈值同步
    await importPracticeRecords(ctx);
    await syncMasteryThreshold(ctx);
    // 10. 导入扩展数据；待校对任务与未完成批次不再参与导入
    await importRegisteredExtensions(ctx);

    return { stats: ctx.stats, masteryIds: [...ctx.masteryIds] };
}

/** 事务提交后调度掌握概率重新评估（原 route 行为保持一致） */
export function scheduleImportMasteryEvaluation(masteryIds: string[]): void {
    if (masteryIds.length) scheduleMasteryEvaluation(masteryIds);
}
