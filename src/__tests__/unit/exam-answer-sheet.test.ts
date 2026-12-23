import { describe, expect, it } from "vitest";
import {
    findAdjacentQuestionId,
    findNextPendingQuestionId,
    resolveAnswerSheetStatus,
    summarizeAnswerSheet,
} from "@/lib/exam/exam-answer-sheet";
import type { AnswerSheetEntry } from "@/lib/exam/exam-answer-sheet";

const baseQuestion = {
    status: "ready" as const,
    errorItemId: "item-1",
    subQuestions: [],
    attempts: [],
};

describe("exam-answer-sheet", () => {
    it("正确解析五种答题卡状态（不可批 / 已批对 / 已批错 / 未作答 / 未录入）", () => {
        expect(resolveAnswerSheetStatus({ ...baseQuestion, status: "failed" }, undefined, true)).toBe("unavailable");
        expect(resolveAnswerSheetStatus({ ...baseQuestion, errorItemId: null }, undefined, true)).toBe("unavailable");
        expect(resolveAnswerSheetStatus(baseQuestion, undefined, true)).toBe("pending");
        expect(resolveAnswerSheetStatus(baseQuestion, { result: "correct" }, true)).toBe("correct");
        expect(resolveAnswerSheetStatus(baseQuestion, { result: "wrong" }, true)).toBe("wrong");
        expect(resolveAnswerSheetStatus(baseQuestion, { result: "not_attempted" }, true)).toBe("not_attempted");
    });

    it("查看模式取最近一次作答结果，无记录时为 pending", () => {
        expect(resolveAnswerSheetStatus(baseQuestion, undefined, false)).toBe("pending");
        expect(resolveAnswerSheetStatus({
            ...baseQuestion,
            attempts: [{ id: "a1", result: "wrong", createdAt: "2026-12-23T00:00:00Z" }],
        }, undefined, false)).toBe("wrong");
    });

    it("多小问录入模式下汇总各小问状态", () => {
        const multi = {
            ...baseQuestion,
            subQuestions: [{ index: 1, stem: "1", answer: "a" }, { index: 2, stem: "2", answer: "b" }],
        };
        expect(resolveAnswerSheetStatus(multi, { subResults: [{ index: 1, result: "correct", score: "", wrongAnswerText: "", mistakeAnalysis: "" }, { index: 2, result: null, score: "", wrongAnswerText: "", mistakeAnalysis: "" }] }, true)).toBe("pending");
        expect(resolveAnswerSheetStatus(multi, { subResults: [{ index: 1, result: "correct", score: "", wrongAnswerText: "", mistakeAnalysis: "" }, { index: 2, result: "wrong", score: "", wrongAnswerText: "", mistakeAnalysis: "" }] }, true)).toBe("wrong");
        expect(resolveAnswerSheetStatus(multi, { subResults: [{ index: 1, result: "not_attempted", score: "", wrongAnswerText: "", mistakeAnalysis: "" }, { index: 2, result: "not_attempted", score: "", wrongAnswerText: "", mistakeAnalysis: "" }] }, true)).toBe("not_attempted");
        expect(resolveAnswerSheetStatus(multi, { subResults: [{ index: 1, result: "correct", score: "", wrongAnswerText: "", mistakeAnalysis: "" }, { index: 2, result: "correct", score: "", wrongAnswerText: "", mistakeAnalysis: "" }] }, true)).toBe("correct");
    });

    it("正确汇总状态计数并支持上一题/下一题与下一个未批（含回绕）", () => {
        const entries: AnswerSheetEntry[] = [
            { id: "q1", displayNumber: 1, status: "pending" },
            { id: "q2", displayNumber: 2, status: "correct" },
            { id: "q3", displayNumber: 3, status: "wrong" },
            { id: "q4", displayNumber: 4, status: "not_attempted" },
            { id: "q5", displayNumber: 5, status: "unavailable" },
            { id: "q6", displayNumber: 6, status: "pending" },
        ];
        expect(summarizeAnswerSheet(entries)).toEqual({
            total: 6,
            recordable: 5,
            correct: 1,
            wrong: 1,
            pending: 2,
            notAttempted: 1,
            unavailable: 1,
        });
        expect(findAdjacentQuestionId(entries, null, "next")).toBe("q1");
        expect(findAdjacentQuestionId(entries, "q1", "prev")).toBeNull();
        expect(findAdjacentQuestionId(entries, "q2", "next")).toBe("q3");
        expect(findAdjacentQuestionId(entries, "q6", "next")).toBeNull();
        expect(findNextPendingQuestionId(entries, null)).toBe("q1");
        expect(findNextPendingQuestionId(entries, "q1")).toBe("q6");
        expect(findNextPendingQuestionId(entries, "q6")).toBe("q1");
        expect(findNextPendingQuestionId([{ id: "q1", displayNumber: 1, status: "correct" }], "q1")).toBeNull();
    });
});
