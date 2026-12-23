// @vitest-environment jsdom
/**
 * 批量导入面板卸载后的收尾：
 * 关闭面板或切换路由后立即停止任务轮询，且不把后台完成的任务自动标记为已读。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BatchImportPanel } from "@/components/batch-import-panel";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { QuestionNumberingProvider } from "@/contexts/QuestionNumberingContext";
import type { ImportTaskDetail } from "@/lib/import/import-task-types";

const mocks = vi.hoisted(() => ({
    createImportTask: vi.fn(),
    fetchImportTask: vi.fn(),
    retryImportTask: vi.fn(),
    markImportTaskRead: vi.fn(),
}));

vi.mock("@/lib/import/import-task-client", () => mocks);
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn() } }));

const image = {
    dataUrl: "data:image/png;base64,AA==",
    info: { outputWidth: 1200, outputHeight: 800, outputBytes: 1024 },
    timings: { read: 1, convert: 2, crop: 3, compress: 4 },
};

function taskDetail(status: ImportTaskDetail["status"], errorItemId: string | null = null): ImportTaskDetail {
    return {
        id: "task-1",
        status,
        mode: "auto",
        subjectId: null,
        targetSubjectId: null,
        excerpt: null,
        batchId: null,
        batchItemKey: null,
        error: null,
        errorItemId,
        errorItemShortId: errorItemId ? "ABC123" : null,
        errorItemSeqNo: errorItemId ? 1 : null,
        notebookName: null,
        duplicate: false,
        hasResult: false,
        unread: true,
        attempts: 1,
        timings: {},
        createdAt: "2026-12-05T00:00:00.000Z",
        finishedAt: null,
        result: null,
        imageData: null,
        paperLevel: null,
        source: null,
    };
}

let container: HTMLDivElement;
let root: Root;

function mount() {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(
        <LanguageProvider>
            <QuestionNumberingProvider>
                <BatchImportPanel images={[image]} onClose={() => undefined} />
            </QuestionNumberingProvider>
        </LanguageProvider>,
    ));
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
    mocks.createImportTask.mockResolvedValue(taskDetail("analyzing"));
    mocks.fetchImportTask.mockResolvedValue(taskDetail("analyzing"));
    mocks.markImportTaskRead.mockResolvedValue(undefined);
});

afterEach(async () => {
    await act(async () => root?.unmount());
    container?.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("批量导入面板卸载", () => {
    it("卸载后停止任务轮询且不自动标记任务已读", async () => {
        mount();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10);
        });

        expect(mocks.createImportTask).toHaveBeenCalledTimes(1);
        expect(mocks.fetchImportTask).toHaveBeenCalledTimes(1);

        const callsAtUnmount = mocks.fetchImportTask.mock.calls.length;
        await act(async () => {
            root.unmount();
            await vi.advanceTimersByTimeAsync(10_000);
        });

        expect(mocks.fetchImportTask).toHaveBeenCalledTimes(callsAtUnmount);
        expect(mocks.markImportTaskRead).not.toHaveBeenCalled();
    });

    it("面板仍打开时，任务完成后正常标记已读", async () => {
        mocks.fetchImportTask.mockResolvedValue(taskDetail("saved", "e1"));
        mount();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10);
        });

        expect(mocks.markImportTaskRead).toHaveBeenCalledWith("task-1");
    });

    it("创建任务不强制 mode=auto，服务端返回待校对时展示校对入口且不标已读", async () => {
        mocks.createImportTask.mockResolvedValue({ ...taskDetail("analyzing"), mode: "review" });
        mocks.fetchImportTask.mockResolvedValue({ ...taskDetail("review"), mode: "review", hasResult: true });
        mount();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(10);
        });

        expect(mocks.createImportTask).toHaveBeenCalledWith(expect.not.objectContaining({ mode: "auto" }));
        expect(mocks.markImportTaskRead).not.toHaveBeenCalled();
        const link = container.querySelector('a[href="/import-tasks/task-1"]');
        expect(link).not.toBeNull();
    });
});
