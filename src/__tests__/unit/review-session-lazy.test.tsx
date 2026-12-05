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

function mount(limit?: number, initialItemId?: string | null) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(
        <LanguageProvider>
            <ReviewSession onClose={() => undefined} limit={limit} initialItemId={initialItemId} />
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

    it("有配图直接展示；查看原题图片在按钮下方展开并可收起；查看原题携带返回地址", async () => {
        const withFigure: DueReviewItem = {
            ...first,
            hasFigure: true,
            figureImage: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
            figureSource: "image",
            hasOriginalImage: true,
        };
        mocks.get.mockResolvedValueOnce({
            items: [withFigure],
            total: 1,
            page: 1,
            pageSize: 10,
            totalPages: 1,
        } satisfies PaginatedResponse<DueReviewItem>);

        mount(10);
        await flush();

        // 配图直接显示
        const figureImg = container.querySelector("figure img") as HTMLImageElement | null;
        expect(figureImg?.src).toContain("data:image/png;base64");

        // 查看原题链接携带回到当前题顺序复习页的 returnTo 参数
        const detailLink = container.querySelector(`a[href^="/error-items/${withFigure.id}"]`) as HTMLAnchorElement | null;
        expect(detailLink?.getAttribute("href")).toContain("returnTo=%2Freview%3Fsession%3D1%26itemId%3Dr1%26limit%3D10");

        // 原题图片默认收起，点击按钮后在下方展开，再次点击收起
        expect(container.querySelector(`img[src*="/api/error-items/${withFigure.id}/image"]`)).toBeNull();
        const toggleButton = [...container.querySelectorAll("button")].find((button) =>
            button.textContent?.includes("查看原题图片"));
        expect(toggleButton).toBeTruthy();
        await act(async () => {
            toggleButton!.click();
        });

        expect(container.querySelector(`img[src*="/api/error-items/${withFigure.id}/image"]`)).not.toBeNull();
        expect(toggleButton!.textContent).toContain("隐藏原题图片");

        await act(async () => {
            toggleButton!.click();
        });
        expect(container.querySelector(`img[src*="/api/error-items/${withFigure.id}/image"]`)).toBeNull();
        expect(toggleButton!.textContent).toContain("查看原题图片");
    });

    it("传入 initialItemId 时自动恢复定位到对应题目", async () => {
        mount(undefined, "r2");
        await flush();

        expect(mocks.get).toHaveBeenCalledTimes(2);
        expect(container.textContent).toContain("第二题");
        expect(container.textContent).toContain("第 2 / 2 题");
    });
});
