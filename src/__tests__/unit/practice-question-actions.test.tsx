// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PracticeQuestionActions } from "@/components/practice/practice-question-actions";
import { PracticePrintSheet } from "@/components/practice/practice-print-sheet";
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

vi.mock("@/components/markdown-renderer", () => ({
    MarkdownRenderer: ({ content }: { content: string }) => <div>{content}</div>,
}));

vi.mock("@/components/print-preview/print-question-text", () => ({
    PrintQuestionText: ({ content }: { content: string }) => <div>{content}</div>,
}));

vi.mock("@/components/question-figure", () => ({
    QuestionFigure: ({ svg }: { svg?: string | null }) => (svg ? <div data-testid="mock-figure">{svg}</div> : null),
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

describe("PracticePrintSheet", () => {
    it("未展开答案时预留作答空白且不渲染参考答案与解析", () => {
        act(() => {
            root.render(
                <PracticePrintSheet
                    question={{
                        questionText: sampleQuestion.questionText,
                        answerText: sampleQuestion.answerText,
                        analysis: sampleQuestion.analysis,
                        figureSvg: "<svg></svg>",
                    }}
                    difficulty="medium"
                    subjectName="数学"
                    showAnswer={false}
                />,
            );
        });

        const sheet = container.querySelector('[data-testid="practice-print-sheet"]') as HTMLElement;
        expect(sheet).toBeTruthy();
        expect(sheet.getAttribute("translate")).toBe("no");
        expect(sheet.className).toContain("hidden");
        expect(sheet.className).toContain("print:block");
        expect(container.querySelector('[data-testid="practice-print-answer-space"]')).toBeTruthy();
        expect(container.querySelector('[data-testid="mock-figure"]')).toBeTruthy();
        expect(container.textContent).not.toContain(sampleQuestion.answerText);
    });

    it("已展开答案时渲染参考答案与详细解析，不再渲染作答空白", () => {
        act(() => {
            root.render(
                <PracticePrintSheet
                    question={{
                        questionText: sampleQuestion.questionText,
                        answerText: sampleQuestion.answerText,
                        analysis: sampleQuestion.analysis,
                    }}
                    difficulty="hard"
                    showAnswer={true}
                />,
            );
        });

        expect(container.querySelector('[data-testid="practice-print-answer-space"]')).toBeNull();
        expect(container.textContent).toContain(sampleQuestion.answerText);
        expect(container.textContent).toContain(sampleQuestion.analysis);
    });
});
