/**
 * 备份导入的写库侧入口：在事务内按 import-parser 规范化后的数据完成全部写入与 ID 映射，
 * 返回导入统计。按实体拆分为各步骤函数，此处只负责创建上下文并按顺序调用。
 */
import type { Prisma } from "@prisma/client";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { scheduleMasteryEvaluation } from "@/lib/mastery";
import type { NormalizedImportData } from "@/lib/backup/import-parser";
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

/** 超过该错题数量时切换为分批短事务提交，避免长事务独占 SQLite 写锁 */
export const BATCH_IMPORT_THRESHOLD = 50;
export const DEFAULT_IMPORT_BATCH_SIZE = 50;

export interface BatchedImportOptions {
    user: { id: string; email: string };
    importAll: boolean;
    normalized: NormalizedImportData;
    batchSize?: number;
    onProgress?: (done: number, total: number) => void;
}

const yieldEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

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

/**
 * 分批短事务导入：按阶段和错题切片提交多个短事务并在批次之间让出写入队列，
 * 避免大备份导入长时间独占 SQLite 写锁导致其他正常写请求超时。
 */
export async function importBackupDataInBatches(options: BatchedImportOptions): Promise<ImportWriterResult> {
    const batchSize = Math.max(1, options.batchSize ?? DEFAULT_IMPORT_BATCH_SIZE);
    const totalErrorItems = options.normalized.errorItems.length;
    const totalSteps = Math.max(1, totalErrorItems + 2);
    let doneSteps = 0;

    // 共享映射上下文；每个短事务进入时绑定当次 tx
    const ctx = createImportContext({
        tx: undefined as unknown as Prisma.TransactionClient,
        user: options.user,
        importAll: options.importAll,
        normalized: options.normalized,
    });

    const runPhase = <T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) =>
        runSerializedTransaction(async (tx) => {
            ctx.tx = tx;
            return fn(tx);
        }, { timeout: 60000 });

    // 阶段 1：偏好设置、错题本、共享关系、题型、标签与卷别分组
    await runPhase(async () => {
        await importPreferences(ctx);
        await importSubjects(ctx);
        await importNotebookShares(ctx);
        await importCustomQuestionTypes(ctx);
        await importSystemTags(ctx);
        await importCustomTags(ctx);
        await preloadErrorItemTags(ctx);
        await importPaperGroups(ctx);
    });
    doneSteps += 1;
    options.onProgress?.(doneSteps, totalSteps);
    await yieldEventLoop();

    // 阶段 2：错题按 batchSize 切片分批短事务写入
    const candidatesByUser = new Map();
    for (let offset = 0; offset < totalErrorItems; offset += batchSize) {
        const slice = options.normalized.errorItems.slice(offset, offset + batchSize);
        await runPhase(async () => {
            await importErrorItems(ctx, slice, candidatesByUser);
        });
        doneSteps += slice.length;
        options.onProgress?.(doneSteps, totalSteps);
        await yieldEventLoop();
    }

    // 阶段 3：真题库、生成练习题、复习计划、试卷、练习记录与扩展
    await runPhase(async () => {
        await importQuestionBanks(ctx);
        await importPracticeQuestions(ctx);
        await importReviewSchedules(ctx);
        await importExamPapers(ctx);
        await importPracticeRecords(ctx);
        await syncMasteryThreshold(ctx);
        await importRegisteredExtensions(ctx);
    });
    doneSteps = totalSteps;
    options.onProgress?.(doneSteps, totalSteps);

    return { stats: ctx.stats, masteryIds: [...ctx.masteryIds] };
}

/** 事务提交后调度掌握概率重新评估（原 route 行为保持一致） */
export function scheduleImportMasteryEvaluation(masteryIds: string[]): void {
    if (masteryIds.length) scheduleMasteryEvaluation(masteryIds);
}
