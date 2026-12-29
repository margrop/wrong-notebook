// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PracticeQuestionActions } from "@/components/practice/practice-question-actions";
import {
    PracticePrintAnswerSpace,
    PracticePrintHeader,
} from "@/components/practice/practice-print-sheet";
import { zh } from "@/lib/i18n/zh";

vi.mock("@/contexts/LanguageContext", () => ({
    useLanguage: () => ({ t: zh, language: "zh" }),
}));

vi.mock("@/lib/feedback", () => ({
    toast: {
        success: vi.fn(),
        error: vi.fn(),
    },
}));

const sampleQuestion = {
    id: "q-425",
    subject: "数学",
    difficulty: "medium",
    questionText: "已知 $x + 1 = 3$，求 $x$ 的值。",
    answerText: "$x = 2$",
    analysis: "移项可得 $x = 3 - 1 = 2$。",
    errorItem: null,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => {
        root.unmount();
    });
    container.remove();
});

describe("PracticeQuestionActions", () => {
    it("点击打印本题按钮调用 window.print", () => {
        const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
        act(() => {
            root.render(<PracticeQuestionActions question={sampleQuestion} />);
        });

        const printBtn = container.querySelector('[data-testid="print-practice-question"]') as HTMLButtonElement;
        expect(printBtn).toBeTruthy();
        act(() => {
            printBtn.click();
        });
        expect(printSpy).toHaveBeenCalledTimes(1);
    });

    it("点击复制 Markdown 按钮将格式化内容写入剪贴板", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText },
            configurable: true,
        });

        act(() => {
            root.render(<PracticeQuestionActions question={sampleQuestion} />);
        });

        const copyBtn = container.querySelector('[data-testid="copy-practice-markdown"]') as HTMLButtonElement;
        expect(copyBtn).toBeTruthy();
        await act(async () => {
            copyBtn.click();
            await Promise.resolve();
        });

        expect(writeText).toHaveBeenCalledTimes(1);
        expect(writeText.mock.calls[0][0]).toContain("# 变式练习题");
        expect(writeText.mock.calls[0][0]).toContain(sampleQuestion.questionText);
    });
});

describe("PracticePrintHeader & PracticePrintAnswerSpace", () => {
    it("打印题头仅在打印时展示且带有防翻译标记", () => {
        act(() => {
            root.render(
                <PracticePrintHeader
                    difficulty="medium"
                    subjectName="数学"
                />,
            );
        });

        const header = container.querySelector('[data-testid="practice-print-header"]') as HTMLElement;
        expect(header).toBeTruthy();
        expect(header.getAttribute("translate")).toBe("no");
        expect(header.className).toContain("hidden");
        expect(header.className).toContain("print:block");
        expect(header.textContent).toContain("变式练习题");
        expect(header.textContent).toContain("数学");
    });

    it("未展开答案时预留作答空白，展开答案后不再渲染空白占位", () => {
        act(() => {
            root.render(
                <PracticePrintAnswerSpace
                    questionText={sampleQuestion.questionText}
                    answerText={sampleQuestion.answerText}
                    showAnswer={false}
                />,
            );
        });
        const space = container.querySelector('[data-testid="practice-print-answer-space"]') as HTMLElement;
        expect(space).toBeTruthy();
        expect(space.className).toContain("hidden");
        expect(space.className).toContain("print:block");

        act(() => {
            root.render(
                <PracticePrintAnswerSpace
                    questionText={sampleQuestion.questionText}
                    answerText={sampleQuestion.answerText}
                    showAnswer={true}
                />,
            );
        });
        expect(container.querySelector('[data-testid="practice-print-answer-space"]')).toBeNull();
    });
});
