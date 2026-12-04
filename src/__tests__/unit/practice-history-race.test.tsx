// @vitest-environment jsdom
/**
 * 练习历史列表：筛选竞态不串数据，「加载更多」期间按钮禁用且不重复追加。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PracticeHistory } from "@/components/practice/practice-history";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import type { PracticeQuestionListResponse, PracticeQuestionSummary } from "@/types/api";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, delete: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    confirmDialog: vi.fn(),
}));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn(), warn: vi.fn() } }));

interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
    const { promise, resolve } = Promise.withResolvers<T>();
    return { promise, resolve };
}

function question(id: string): PracticeQuestionSummary {
    return {
        id,
        questionText: `题目 ${id}`,
        difficulty: "medium",
        source: "ai",
        generatedAt: "2026-12-01T00:00:00.000Z",
        createdAt: "2026-12-01T00:00:00.000Z",
        errorItem: null,
        attemptCount: 0,
        lastAttempt: null,
    };
}

function page(items: PracticeQuestionSummary[], pageNo: number, hasMore: boolean): PracticeQuestionListResponse {
    return { page: pageNo, pageSize: 20, total: items.length, hasMore, items };
}

const pending = new Map<string, Deferred<PracticeQuestionListResponse>>();

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 0);
        await promise;
    });
}

function requestKey(tag: string, pageNo: number): string {
    return `${tag}:${pageNo}`;
}

function setTag(value: string) {
    const input = container.querySelector("input") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
}

function loadMoreButton(): HTMLButtonElement | null {
    return [...container.querySelectorAll("button")].find((button) =>
        button.textContent?.includes(translations.zh.practice.history?.loadMore ?? "加载更多")) as HTMLButtonElement | null;
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    pending.clear();
    mocks.get.mockImplementation((url: string) => {
        if (url === "/api/notebooks") return Promise.resolve([]);
        const parsed = new URL(url, "http://localhost");
        const item = deferred<PracticeQuestionListResponse>();
        pending.set(requestKey(parsed.searchParams.get("tag") ?? "", Number(parsed.searchParams.get("page"))), item);
        return item.promise;
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("练习历史列表竞态", () => {
    it("快速切换知识点时旧响应不覆盖最新筛选", async () => {
        await act(async () => root.render(<LanguageProvider><PracticeHistory /></LanguageProvider>));
        pending.get(requestKey("", 1))!.resolve(page([question("a")], 1, false));
        await flush();

        await act(async () => setTag("x"));
        await act(async () => setTag("y"));

        pending.get(requestKey("y", 1))!.resolve(page([question("y")], 1, false));
        await flush();
        expect(container.textContent).toContain("题目 y");

        pending.get(requestKey("x", 1))!.resolve(page([question("x")], 1, false));
        await flush();
        expect(container.textContent).toContain("题目 y");
        expect(container.textContent).not.toContain("题目 x");
    });

    it("加载更多期间按钮禁用，且旧分页不追加到新筛选列表", async () => {
        await act(async () => root.render(<LanguageProvider><PracticeHistory /></LanguageProvider>));
        pending.get(requestKey("", 1))!.resolve(page([question("a")], 1, true));
        await flush();

        await act(async () => loadMoreButton()!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
        await flush();
        expect(loadMoreButton()!.disabled).toBe(true);

        await act(async () => setTag("z"));
        pending.get(requestKey("z", 1))!.resolve(page([question("z")], 1, false));
        await flush();
        expect(container.textContent).toContain("题目 z");

        // 旧筛选的空标签第 2 页晚于新筛选返回，不能被追加到新列表
        pending.get(requestKey("", 2))!.resolve(page([question("old-page")], 2, true));
        await flush();
        expect(container.textContent).not.toContain("题目 old-page");
    });

    it("连续点击加载更多只发起一次分页请求", async () => {
        await act(async () => root.render(<LanguageProvider><PracticeHistory /></LanguageProvider>));
        pending.get(requestKey("", 1))!.resolve(page([question("a")], 1, true));
        await flush();

        const callsBefore = mocks.get.mock.calls.length;
        await act(async () => loadMoreButton()!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
        await flush();
        expect(loadMoreButton()!.disabled).toBe(true);

        await act(async () => loadMoreButton()!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
        await flush();
        expect(mocks.get.mock.calls.length - callsBefore).toBe(1);

        pending.get(requestKey("", 2))!.resolve(page([question("b")], 2, false));
        await flush();
        expect(container.textContent).toContain("题目 a");
        expect(container.textContent).toContain("题目 b");
        expect(container.querySelectorAll("[href^='/practice?questionId=']")).toHaveLength(2);
    });
});
