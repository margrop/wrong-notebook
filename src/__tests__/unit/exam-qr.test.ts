import { describe, expect, it } from "vitest";
import { buildExamQuestionQr, examQuestionQrPayload, parseExamQuestionQrPayload } from "@/lib/exam/exam-qr";

describe("试卷题目定位二维码", () => {
    it("负载编码试卷 ID 与题目 ID，并能还原", () => {
        const payload = examQuestionQrPayload("paper-1", "question-9");
        expect(payload).toBe("WN1|paper-1|question-9");
        expect(parseExamQuestionQrPayload(payload)).toEqual({ paperId: "paper-1", questionId: "question-9" });
    });

    it("非试卷定位标记或字段不全时解析返回 null", () => {
        for (const text of ["", "WN1|paper-1", "WN1|paper-1|question-9|extra", "WN2|paper-1|question-9", "plain text"]) {
            expect(parseExamQuestionQrPayload(text)).toBeNull();
        }
    });

    it("生成含静区的二维码 SVG 路径，同一内容结果稳定", () => {
        const first = buildExamQuestionQr(examQuestionQrPayload("paper-1", "question-9"));
        const second = buildExamQuestionQr(examQuestionQrPayload("paper-1", "question-9"));
        expect(first).toEqual(second);
        expect(first.viewBox).toMatch(/^0 0 \d+ \d+$/);
        expect(first.path.length).toBeGreaterThan(0);
        expect(first.path.startsWith("M")).toBe(true);
        // 路径按行合并为矩形，不应每格一个节点
        expect(first.path.split("M").length - 1).toBeLessThan(1000);
    });
});
