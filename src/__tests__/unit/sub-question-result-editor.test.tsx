// @vitest-environment jsdom
/**
 * 多小问录入器可同时渲染多份：得分输入 id 唯一，label 指向自身输入
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SubQuestionResultEditor } from "@/components/sub-question-result-editor";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { SubQuestion } from "@/lib/question/sub-questions";
import type { SubQuestionResultDraft } from "@/components/sub-question-result-editor";

const questions: SubQuestion[] = [
    { index: 1, stem: "第一小问", answer: "1" },
    { index: 2, stem: "第二小问", answer: "2" },
];

const value: SubQuestionResultDraft[] = questions.map((question) => ({
    index: question.index,
    result: null,
    score: "",
    wrongAnswerText: "",
    mistakeAnalysis: "",
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("多小问录入器 id 唯一", () => {
    it("两份录入器并存时得分输入 id 不重复且标签指向各自输入", async () => {
        await act(async () => root.render(
            <LanguageProvider>
                <SubQuestionResultEditor questions={questions} value={value} onChange={() => undefined} showScore />
                <SubQuestionResultEditor questions={questions} value={value} onChange={() => undefined} showScore />
            </LanguageProvider>,
        ));

        const inputs = [...container.querySelectorAll<HTMLInputElement>('input[type="number"]')];
        expect(inputs).toHaveLength(4);
        const ids = inputs.map((input) => input.id);
        expect(new Set(ids).size).toBe(ids.length);

        const labels = [...container.querySelectorAll<HTMLLabelElement>("label[for]")];
        expect(labels).toHaveLength(4);
        for (const label of labels) {
            const target = container.querySelector<HTMLInputElement>(`input[id="${label.htmlFor}"]`);
            expect(target).toBeTruthy();
            expect(target!.id).toBe(label.htmlFor);
        }
    });
});
