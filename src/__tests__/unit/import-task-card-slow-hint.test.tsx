// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImportTaskCard } from "@/components/import-tasks/import-task-card";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { QuestionNumberingProvider } from "@/contexts/QuestionNumberingContext";
import { TimeZoneProvider } from "@/contexts/TimeZoneContext";
import type { ImportTaskSummary } from "@/lib/import/import-task-types";

const baseTask: ImportTaskSummary = {
    id: "task-1",
    status: "saved",
    mode: "auto",
    unread: false,
    attempts: 1,
    excerpt: "如图，一个正方形网格……",
    error: null,
    errorItemId: "item-1",
    errorItemShortId: "CLdYu9",
    errorItemSeqNo: 1,
    notebookName: "初中数学",
    duplicate: false,
    hasResult: true,
    batchId: null,
    subjectId: null,
    targetSubjectId: null,
    batchItemKey: null,
    timings: { client: { read: 16 }, server: { analyze: 12_000, save: 37 } },
    createdAt: "2026-12-26T06:02:00.000Z",
    finishedAt: "2026-12-26T06:02:15.000Z",
};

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

async function renderCard(task: ImportTaskSummary) {
    await act(async () => {
        root.render(
            <LanguageProvider>
                <TimeZoneProvider>
                    <QuestionNumberingProvider>
                        <ImportTaskCard task={task} />
                    </QuestionNumberingProvider>
                </TimeZoneProvider>
            </LanguageProvider>,
        );
    });
}

describe("ImportTaskCard AI 识题耗时过长提示 (#423)", () => {
    it("AI 识别耗时正常（< 45s）时不展示慢模型提示", async () => {
        await renderCard(baseTask);
        expect(container.querySelector('[data-testid="import-task-slow-ai-hint"]')).toBeNull();
    });

    it("AI 识别耗时达到 45 秒及以上时展示调低思考强度与换用轻量视觉模型的引导提示", async () => {
        await renderCard({
            ...baseTask,
            timings: { client: { read: 16 }, server: { analyze: 246_000, save: 37 } },
        });
        const hint = container.querySelector('[data-testid="import-task-slow-ai-hint"]');
        expect(hint).not.toBeNull();
        expect(hint?.textContent).toContain("思考强度");
        expect(hint?.textContent).toContain("轻量视觉模型");
    });
});
