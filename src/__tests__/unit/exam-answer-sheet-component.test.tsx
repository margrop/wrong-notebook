// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExamAnswerSheet } from "@/components/exam/exam-answer-sheet";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { AnswerSheetSection } from "@/lib/exam/exam-answer-sheet";

const sectionsWithPending: AnswerSheetSection[] = [
    {
        title: "一、选择题",
        items: [
            { id: "q1", displayNumber: 1, status: "correct" },
            { id: "q2", displayNumber: 2, status: "pending" },
            { id: "q3", displayNumber: 3, status: "pending" },
        ],
    },
];

const sectionsAllRecorded: AnswerSheetSection[] = [
    {
        title: "一、选择题",
        items: [
            { id: "q1", displayNumber: 1, status: "correct" },
            { id: "q2", displayNumber: 2, status: "wrong" },
        ],
    },
];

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

describe("ExamAnswerSheet 右侧固定答题卡与录入结果入口 (#421)", () => {
    it("展示未录入题数提醒并支持点击「录入结果」入口", async () => {
        const onStartRecording = vi.fn();
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ExamAnswerSheet
                        sections={sectionsWithPending}
                        activeQuestionId="q1"
                        isEditing={false}
                        onJump={vi.fn()}
                        canRecord
                        onStartRecording={onStartRecording}
                    />
                </LanguageProvider>,
            );
        });

        expect(container.querySelector('[data-testid="exam-sheet-pending-status"]')?.textContent).toContain("还有 2 题未录入结果");
        const recordBtn = container.querySelector<HTMLButtonElement>('[data-testid="exam-sheet-record-results"]');
        expect(recordBtn).not.toBeNull();
        await act(async () => {
            recordBtn!.click();
        });
        expect(onStartRecording).toHaveBeenCalledTimes(1);
    });

    it("全部可批题均已录入时展示已全部录入提示，并支持桌面端收起/展开题号网格", async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ExamAnswerSheet
                        sections={sectionsAllRecorded}
                        activeQuestionId="q1"
                        isEditing={false}
                        onJump={vi.fn()}
                        canRecord
                        onStartRecording={vi.fn()}
                    />
                </LanguageProvider>,
            );
        });

        expect(container.querySelector('[data-testid="exam-sheet-pending-status"]')?.textContent).toContain("全部可批题已录入");
        const desktopToggle = container.querySelector<HTMLButtonElement>('[data-testid="exam-sheet-toggle-desktop"]');
        expect(desktopToggle?.getAttribute("aria-expanded")).toBe("true");

        await act(async () => {
            desktopToggle!.click();
        });
        expect(desktopToggle?.getAttribute("aria-expanded")).toBe("false");
        expect(container.querySelector('[data-testid="exam-sheet-record-results"]')).not.toBeNull();
    });

    it("录入模式下展示「保存结果」与「取消」按钮并触发对应回调", async () => {
        const onSaveResults = vi.fn();
        const onCancelRecording = vi.fn();

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ExamAnswerSheet
                        sections={sectionsWithPending}
                        activeQuestionId="q2"
                        isEditing
                        onJump={vi.fn()}
                        canRecord
                        selectedCount={1}
                        canSave
                        onSaveResults={onSaveResults}
                        onCancelRecording={onCancelRecording}
                    />
                </LanguageProvider>,
            );
        });

        const saveBtn = container.querySelector<HTMLButtonElement>('[data-testid="exam-sheet-save-results"]');
        const cancelBtn = container.querySelector<HTMLButtonElement>('[data-testid="exam-sheet-cancel-results"]');
        expect(saveBtn).not.toBeNull();
        expect(cancelBtn).not.toBeNull();

        await act(async () => {
            saveBtn!.click();
            cancelBtn!.click();
        });
        expect(onSaveResults).toHaveBeenCalledTimes(1);
        expect(onCancelRecording).toHaveBeenCalledTimes(1);
    });
});
