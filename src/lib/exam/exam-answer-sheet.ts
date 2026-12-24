import type { ExamQuestionDetail, PracticeResult } from "@/types/api";
import type { ExamResultDraft } from "@/components/sub-question-result-editor";

/** 答题卡单个题号的批改状态 */
export type AnswerSheetItemStatus = "correct" | "wrong" | "pending" | "not_attempted" | "unavailable";

export interface AnswerSheetEntry {
    id: string;
    displayNumber: number;
    status: AnswerSheetItemStatus;
}

export interface AnswerSheetSection {
    title: string;
    items: AnswerSheetEntry[];
}

export interface AnswerSheetSummary {
    total: number;
    recordable: number;
    correct: number;
    wrong: number;
    pending: number;
    notAttempted: number;
    unavailable: number;
}

function summarizeSubResults(results: readonly (PracticeResult | null)[]): AnswerSheetItemStatus {
    if (results.length === 0 || results.some((result) => result === null)) return "pending";
    if (results.some((result) => result === "wrong")) return "wrong";
    if (results.every((result) => result === "not_attempted")) return "not_attempted";
    return "correct";
}

/**
 * 解析单道试卷题在答题卡上的显示状态：
 * - 不可批（未生成完成或原题已删除）：unavailable
 * - 录入模式：优先按草稿状态判定（含多小问汇总）
 * - 查看模式：按最近一次作答记录判定
 */
export function resolveAnswerSheetStatus(
    question: Pick<ExamQuestionDetail, "status" | "errorItemId" | "subQuestions" | "attempts">,
    draftEntry: ExamResultDraft | undefined,
    isEditing: boolean,
): AnswerSheetItemStatus {
    if (question.status !== "ready" || !question.errorItemId) return "unavailable";
    if (isEditing) {
        const subQuestions = question.subQuestions ?? [];
        if (subQuestions.length > 0) {
            const subResults = draftEntry?.subResults;
            if (!subResults || subResults.length < subQuestions.length) return "pending";
            return summarizeSubResults(subResults.map((item) => item.result));
        }
        return draftEntry?.result ?? "pending";
    }
    if (question.attempts.length === 0) return "pending";
    const latest = question.attempts[0];
    return latest.result ?? "pending";
}

/** 汇总答题卡各状态题数 */
export function summarizeAnswerSheet(entries: readonly AnswerSheetEntry[]): AnswerSheetSummary {
    const summary: AnswerSheetSummary = {
        total: entries.length,
        recordable: 0,
        correct: 0,
        wrong: 0,
        pending: 0,
        notAttempted: 0,
        unavailable: 0,
    };
    for (const entry of entries) {
        if (entry.status === "unavailable") {
            summary.unavailable += 1;
            continue;
        }
        summary.recordable += 1;
        if (entry.status === "correct") summary.correct += 1;
        else if (entry.status === "wrong") summary.wrong += 1;
        else if (entry.status === "not_attempted") summary.notAttempted += 1;
        else summary.pending += 1;
    }
    return summary;
}

/** 上一题 / 下一题跳转目标 ID */
export function findAdjacentQuestionId(
    entries: readonly AnswerSheetEntry[],
    currentId: string | null,
    direction: "prev" | "next",
): string | null {
    if (entries.length === 0) return null;
    if (!currentId) {
        return direction === "next" ? entries[0].id : entries[entries.length - 1].id;
    }
    const index = entries.findIndex((entry) => entry.id === currentId);
    if (index === -1) {
        return direction === "next" ? entries[0].id : entries[entries.length - 1].id;
    }
    const nextIndex = direction === "next" ? index + 1 : index - 1;
    if (nextIndex < 0 || nextIndex >= entries.length) return null;
    return entries[nextIndex].id;
}

/** 查找下一个未录入（pending）题号 ID，支持从末尾回绕到开头 */
export function findNextPendingQuestionId(
    entries: readonly AnswerSheetEntry[],
    currentId: string | null,
): string | null {
    if (entries.length === 0) return null;
    const startIndex = currentId
        ? entries.findIndex((entry) => entry.id === currentId) + 1
        : 0;
    for (let offset = 0; offset < entries.length; offset += 1) {
        const idx = (startIndex + offset) % entries.length;
        if (entries[idx].status === "pending") {
            return entries[idx].id;
        }
    }
    return null;
}
