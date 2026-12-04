// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { measureExamPrintRegions } from "@/lib/hooks/use-exam-print-regions";

const rect = (left: number, top: number, width: number, height: number): DOMRect => ({
    x: left,
    y: top,
    top,
    left,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
});

describe("打印稿题目区域测量", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("按 A4 正文宽度克隆打印稿，输出逐题归一化坐标与页号", async () => {
        const root = document.createElement("div");
        root.className = "exam-sheet";
        root.innerHTML = `
            <div class="answer-space-controls">控件不应计入版面</div>
            <div class="exam-question" data-question-id="q1"><svg class="exam-qr-marker"></svg></div>
            <div class="exam-question" data-question-id="q2"></div>
        `;
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
            const questionId = (this as HTMLElement).dataset.questionId;
            if (questionId === "q1") return rect(50, 100, 500, 200);
            if (questionId === "q2") return rect(50, 1200, 500, 100);
            if (this.classList.contains("exam-qr-marker")) return rect(520, 112, 24, 24);
            if (this.classList.contains("exam-sheet")) return rect(0, 0, 600, 0);
            return rect(0, 0, 0, 0);
        });

        const measured = await measureExamPrintRegions(root, {
            widthPx: 600,
            pageHeightPx: 1000,
            imageTimeoutMs: 10,
        });

        expect(measured).toHaveLength(2);
        expect(measured[0]).toEqual({
            questionId: "q1",
            fragments: [{ page: 1, x: 50 / 600, y: 0.1, w: 500 / 600, h: 0.2 }],
            markers: [{ page: 1, x: 520 / 600, y: 0.112, w: 24 / 600, h: 24 / 1000 }],
        });
        expect(measured[1]).toEqual({
            questionId: "q2",
            fragments: [{ page: 2, x: 50 / 600, y: 0.2, w: 500 / 600, h: 0.1 }],
            markers: [],
        });
        expect(document.querySelector(".exam-sheet[aria-hidden]")).toBeNull();
    });
});
