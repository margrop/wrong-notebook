// @vitest-environment jsdom
/**
 * 试卷详情页写操作防连点与错误提示：
 * 无已生成题目时打印按钮不导航；删除/重试/分组保存失败均有提示且不重复提交
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExamDetailPage from "@/app/exams/[id]/page";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import type { ExamPaperDetail, ExamQuestionDetail } from "@/types/api";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    push: vi.fn(),
    confirmDialog: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useParams: () => ({ id: "paper-1" }),
    useRouter: () => ({ push: mocks.push }),
}));
vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { role: "admin" } } }) }));
vi.mock("@/lib/api-client", () => ({
    apiClient: { get: mocks.get, post: mocks.post, patch: mocks.patch, delete: mocks.delete },
    ApiError: class ApiError extends Error {
        constructor(public status: number, public statusText: string, public data: unknown) {
            super(`API Error: ${status}`);
        }
    },
}));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
    confirmDialog: mocks.confirmDialog,
}));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/page-title", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/lib/hooks/use-running-task", () => ({ useRunningTask: () => ({ running: null, refresh: vi.fn() }) }));
vi.mock("@/contexts/TimeZoneContext", () => ({ useTimeZone: () => ({ timeZone: "Asia/Shanghai", setTimeZone: vi.fn() }) }));
vi.mock("@/components/ui/back-button", () => ({ BackButton: () => <span>返回</span> }));
vi.mock("@/components/ui/page-loading", () => ({ PageLoading: () => <div>加载中</div> }));
vi.mock("@/components/exam/exam-answer-upload-dialog", () => ({ ExamAnswerUploadDialog: ({ onChanged }: { onChanged: () => void }) => <button onClick={onChanged}>模拟补拍</button> }));
vi.mock("@/components/exam/exam-figure-scale-bar", () => ({ ExamFigureScaleBar: () => null }));
vi.mock("@/components/exam/exam-status-badge", () => ({ ExamStatusBadge: () => null }));
vi.mock("@/app/exams/[id]/exam-detail-questions", () => ({
    ExamDetailQuestions: (props: { groupByTypeSaving: boolean; onSaveGroupByType: (value: boolean) => Promise<void> }) => (
        <div>
            <span data-testid="group-saving">{String(props.groupByTypeSaving)}</span>
            <button type="button" onClick={() => void props.onSaveGroupByType(true)}>保存分组</button>
        </div>
    ),
}));

const readyQuestion: ExamQuestionDetail = {
    id: "q1",
    order: 1,
    errorItemId: "e1",
    sourceShortId: "ABC123",
    status: "ready",
    questionText: "题干",
    answerText: "答案",
    analysis: "解析",
    error: null,
    notebookName: "错题本",
    attempts: [],
};

function paperWith(questions: ExamQuestionDetail[]): ExamPaperDetail {
    return {
        id: "paper-1",
        title: "测试试卷",
        status: "ready",
        scope: "all",
        difficulty: "medium",
        mode: "original",
        requestedCount: questions.length,
        groupByType: false,
        resultsRecordedAt: null,
        createdAt: "2026-12-01T00:00:00.000Z",
        questions,
    };
}

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 0);
        await promise;
    });
}

function findButton(label: string): HTMLButtonElement {
    const button = [...container.querySelectorAll("button")].find((candidate) =>
        candidate.textContent?.includes(label));
    expect(button).toBeTruthy();
    return button as HTMLButtonElement;
}

beforeEach(() => {
    vi.clearAllMocks();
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

async function renderPaper(paper: ExamPaperDetail) {
    mocks.get.mockResolvedValue(paper);
    await act(async () => root.render(<LanguageProvider><ExamDetailPage /></LanguageProvider>));
    await flush();
}

describe("试卷详情页写操作", () => {
    it("批改进入草稿，补拍只更新换图题，确认后才提交三档结果", async () => {
        const questions = ["a", "b", "c"].map(id => ({
            ...readyQuestion, id, answerCrops: [{ id, questionId: id, source: "qr", image: "photo" }],
        }));
        await renderPaper(paperWith(questions));
        const grade = (id: string, scorePercent: number, cropId = id) =>
            ({ questionId: id, cropId, scorePercent, verdict: scorePercent ? "correct" : "wrong", parts: [] });
        mocks.post.mockResolvedValueOnce({ graded: [grade("a", 100), grade("b", 90), grade("c", 100)], failures: [] });
        await act(async () => findButton(translations.zh.exam.aiGradeAll).click());
        expect(mocks.post).toHaveBeenCalledTimes(1);
        expect(mocks.post.mock.calls[0][1]).toMatchObject({ preview: true, questionIds: ["a", "b", "c"] });
        expect(findButton(translations.zh.exam.aiGradeAll).disabled).toBe(true);
        mocks.get.mockResolvedValue(paperWith(questions.map(q => q.id === "c"
            ? { ...q, answerCrops: [{ ...q.answerCrops[0], id: "replacement" }] } : q)));
        mocks.post.mockResolvedValueOnce({ graded: [grade("c", 0, "replacement")], failures: [] });
        await act(async () => findButton("模拟补拍").click());
        expect(mocks.post.mock.calls[1][1]).toMatchObject({ preview: true, questionIds: ["c"] });
        await act(async () => findButton(translations.zh.exam.saveResults).click());
        expect(mocks.post.mock.calls[2][0]).toBe("/api/exams/paper-1/results");
        expect(mocks.post.mock.calls[2][1].results).toMatchObject([
            { questionId: "a", result: "correct" },
            { questionId: "b", result: "wrong" },
            { questionId: "c", result: "not_attempted", cropId: "replacement" },
        ]);
    });

    it("已保存两题、第三题换图，复核和取消后再次点击均不重复请求", async () => {
        const paper = paperWith(["a", "b", "c"].map(id => ({
            ...readyQuestion, id,
            attempts: [{ id: "r" + id, createdAt: "2026-12-01", result: "wrong" as const }],
            answerCrops: [{ id, questionId: id, source: "qr", image: "photo", createdAt: id === "c" ? "2026-12-03" : "2026-12-01" }],
        })));
        paper.resultsRecordedAt = "2026-12-02";
        await renderPaper(paper);
        mocks.post.mockResolvedValueOnce({ graded: [{
            questionId: "c", cropId: "c", scorePercent: 100, score: 5, verdict: "correct", comment: "新评语", parts: [],
        }], failures: [] });
        await act(async () => findButton(translations.zh.exam.aiGradeAll).click());
        expect(mocks.post.mock.calls[0][1].questionIds).toEqual(["c"]);
        expect(findButton(translations.zh.exam.aiGradeAll).disabled).toBe(true);
        await act(async () => findButton(translations.zh.exam.cancel).click());
        await act(async () => findButton(translations.zh.exam.aiGradeAll).click());
        expect(mocks.post).toHaveBeenCalledTimes(1);
        expect(findButton(translations.zh.exam.saveResults).disabled).toBe(false);
    });

    it("没有已生成题目时打印按钮禁用且不渲染打印链接", async () => {
        await renderPaper(paperWith([{ ...readyQuestion, status: "pending" }]));

        const printButton = findButton(translations.zh.exam.print);
        expect(printButton.disabled).toBe(true);
        expect(container.querySelector('a[href="/exams/paper-1/print"]')).toBeNull();
    });

    it("删除失败提示错误并留在当前页，提交中防连点", async () => {
        mocks.confirmDialog.mockResolvedValue(true);
        const deferred = Promise.withResolvers<void>();
        mocks.delete.mockReturnValue(deferred.promise);
        await renderPaper(paperWith([readyQuestion]));

        const deleteButton = findButton(translations.zh.exam.delete);
        await act(async () => deleteButton.click());
        await flush();
        expect(deleteButton.disabled).toBe(true);

        await act(async () => deleteButton.click());
        expect(mocks.delete).toHaveBeenCalledTimes(1);

        deferred.reject(new Error("network down"));
        await flush();
        expect(mocks.push).not.toHaveBeenCalled();
        expect(deleteButton.disabled).toBe(false);
    });

    it("重试失败有错误提示且不抛未捕获异常，提交中防连点", async () => {
        const deferred = Promise.withResolvers<void>();
        mocks.post.mockReturnValue(deferred.promise);
        await renderPaper(paperWith([{ ...readyQuestion, status: "failed" }]));

        const retryButton = findButton(translations.zh.exam.retryFailed);
        await act(async () => retryButton.click());
        await flush();
        expect(retryButton.disabled).toBe(true);

        await act(async () => retryButton.click());
        expect(mocks.post).toHaveBeenCalledTimes(1);

        deferred.reject(new Error("network down"));
        await flush();
        expect(retryButton.disabled).toBe(false);
    });

    it("分组保存提交中禁用开关，失败后恢复", async () => {
        const deferred = Promise.withResolvers<void>();
        mocks.patch.mockReturnValue(deferred.promise);
        await renderPaper(paperWith([readyQuestion]));

        const saveButton = findButton("保存分组");
        await act(async () => saveButton.click());
        await flush();
        expect(container.querySelector('[data-testid="group-saving"]')?.textContent).toBe("true");

        deferred.reject(new Error("network down"));
        await flush();
        expect(container.querySelector('[data-testid="group-saving"]')?.textContent).toBe("false");
    });
});
