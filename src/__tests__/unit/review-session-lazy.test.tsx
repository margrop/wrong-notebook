// @vitest-environment jsdom
/**
 * 顺序复习按页懒加载：进入时只取第一页，翻到页尾才请求下一页。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReviewSession } from "@/components/review/review-session";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { DueReviewItem, PaginatedResponse } from "@/types/api";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    post: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, post: mocks.post } }));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn() } }));

function reviewItem(id: string, questionText: string): DueReviewItem {
    return {
        id,
        questionText,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        answerText: "答案",
        analysis: null,
        figureSvg: null,
        subQuestions: null,
        hasOriginalImage: false,
        tags: [],
        reviewStage: 0,
        nextReviewAt: "2026-12-05T00:00:00.000Z",
    };
}

const first = reviewItem("r1", "第一题");
const second = reviewItem("r2", "第二题");

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 0);
        await promise;
    });
}

function mount(limit?: number) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(
        <LanguageProvider>
            <ReviewSession onClose={() => undefined} limit={limit} />
        </LanguageProvider>,
    ));
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.get.mockImplementation(async (url: string) => {
        const page = new URL(url, "http://localhost").searchParams.get("page");
        const items = page === "2" ? [second] : [first];
        return {
            items,
            total: 2,
            page: Number(page),
            pageSize: 18,
            totalPages: 2,
        } satisfies PaginatedResponse<DueReviewItem>;
    });
});

afterEach(async () => {
    await act(async () => root?.unmount());
    container?.remove();
    vi.unstubAllGlobals();
});

describe("顺序复习懒加载", () => {
    it("指定本轮题数时一次取回并按题数结束", async () => {
        mount(1);
        await flush();

        expect(mocks.get).toHaveBeenCalledTimes(1);
        expect(mocks.get.mock.calls[0][0]).toContain("pageSize=1");
        expect(container.textContent).toContain("第 1 / 1 题");

        const skip = [...container.querySelectorAll("button")].find((button) =>
            button.textContent?.includes("跳过本题"));
        await act(async () => {
            skip!.click();
            await flush();
        });

        expect(mocks.get).toHaveBeenCalledTimes(1);
        expect(container.textContent).toContain("本轮复习完成");
    });

    it("进入时只请求第一页，翻到页尾后再取下一页", async () => {
        mount();
        await flush();

        expect(mocks.get).toHaveBeenCalledTimes(1);
        expect(mocks.get.mock.calls[0][0]).toContain("page=1");
        expect(container.textContent).toContain("第一题");

        const skip = [...container.querySelectorAll("button")].find((button) =>
            button.textContent?.includes("跳过本题"));
        expect(skip).toBeTruthy();
        await act(async () => {
            skip!.click();
            await flush();
        });

        expect(mocks.get).toHaveBeenCalledTimes(2);
        expect(mocks.get.mock.calls[1][0]).toContain("page=2");
        expect(container.textContent).toContain("第二题");
    });
});
