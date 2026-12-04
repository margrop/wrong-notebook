// @vitest-environment jsdom
/**
 * 列表加载失败兜底：错题列表与今日复习页
 * 验证请求失败时展示错误提示与重试按钮，不再误显示空态或永久骨架屏；重试成功后恢复列表/空态。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReviewPage from "@/app/review/page";
import { ErrorListContent } from "@/components/error-list/error-list-content";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import type { ErrorItemSummary, PaginatedResponse } from "@/types/api";

const mocks = vi.hoisted(() => ({ get: vi.fn(), push: vi.fn(), replace: vi.fn() }));

vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get } }));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn() } }));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mocks.push, replace: mocks.replace, back: vi.fn() }),
    usePathname: () => "/review",
    useSearchParams: () => new URLSearchParams(),
}));

const item: ErrorItemSummary = {
    id: "c1",
    shortId: "ABC123",
    seqNo: 1,
    questionText: "测试题干",
    mistakeStatus: "wrongAttempt",
    knowledgePoints: "二次函数",
    difficultyStars: 1,
    masteryStatus: "new",
    masteryProbability: 0.2,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    hasFigure: false,
    questionType: "single_choice",
};

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 0);
        await promise;
    });
}

function mount(node: React.ReactNode) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(node));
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
    localStorage.clear();
    sessionStorage.clear();
});

afterEach(async () => {
    await act(async () => root?.unmount());
    container?.remove();
    vi.unstubAllGlobals();
});

describe("错题列表加载失败", () => {
    it("失败时显示错误与重试，重试成功后恢复卡片且不显示空态", async () => {
        let listCalls = 0;
        mocks.get.mockImplementation(async (url: string) => {
            if (url === "/api/question-types") return [];
            if (url === "/api/user") return { educationStage: "junior", enrollmentYear: 2024 };
            if (url.startsWith("/api/tags?")) return { tags: [] };
            if (url.startsWith("/api/error-items/list")) {
                listCalls += 1;
                if (listCalls === 1) throw new Error("network down");
                const page: PaginatedResponse<ErrorItemSummary> = {
                    items: [item], total: 1, page: 1, pageSize: 12, totalPages: 1,
                };
                return page;
            }
            return [];
        });

        mount(<LanguageProvider><ErrorListContent subjectId="nb1" subjectName="数学" /></LanguageProvider>);
        await flush();

        expect(container.textContent).toContain(translations.zh.notebook.loadErrorTitle);
        expect(container.textContent).not.toContain(translations.zh.notebook.emptyList);

        act(() => findButton(translations.zh.notebook.loadErrorRetry).click());
        await flush();

        expect(container.textContent).not.toContain(translations.zh.notebook.loadErrorTitle);
        expect(container.textContent).toContain("测试题干");
    });
});

describe("今日复习加载失败", () => {
    it("失败时显示错误与重试，重试成功后回到正常空态", async () => {
        let reviewCalls = 0;
        mocks.get.mockImplementation(async (url: string) => {
            if (url === "/api/question-types") return [];
            if (url === "/api/user") return { educationStage: "junior", enrollmentYear: 2024 };
            if (url.startsWith("/api/tags?")) return { tags: [] };
            if (url.startsWith("/api/review/due")) {
                reviewCalls += 1;
                if (reviewCalls === 1) throw new Error("network down");
                const page: PaginatedResponse<ErrorItemSummary> = {
                    items: [], total: 0, page: 1, pageSize: 12, totalPages: 0,
                };
                return page;
            }
            return [];
        });

        mount(<LanguageProvider><ReviewPage /></LanguageProvider>);
        await flush();

        expect(container.textContent).toContain(translations.zh.review.loadErrorTitle);

        act(() => findButton(translations.zh.review.loadErrorRetry).click());
        await flush();

        expect(container.textContent).not.toContain(translations.zh.review.loadErrorTitle);
        expect(container.textContent).toContain(translations.zh.review.empty);
    });
});
