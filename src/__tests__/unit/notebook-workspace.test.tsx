// @vitest-environment jsdom
/**
 * 错题本三 Tab 工作台（Phase 1 + Phase 2）核心行为单测：
 * - 工作台布局渲染「错题列表 / 在线巩固 / 组卷打印」并正确高亮当前 Tab，录题页自动放行
 * - 错题本卡片展示待复习角标且点击不冒泡触发卡片跳转
 * - 旧一级路由重定向组件按错题本数量智能分流
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotebookWorkspaceLayout from "@/app/notebooks/[id]/layout";
import { NotebookCard } from "@/components/notebook-card";
import { NotebookEntryRedirect } from "@/components/notebook/notebook-entry-redirect";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import type { Notebook } from "@/types/api";

const mocks = vi.hoisted(() => ({
    pathname: "/notebooks/nb1",
    get: vi.fn(),
    replace: vi.fn(),
    push: vi.fn(),
    session: { status: "authenticated", data: { user: { role: "user" } } },
}));

vi.mock("next-auth/react", () => ({ useSession: () => mocks.session }));
vi.mock("next/navigation", () => ({
    useParams: () => ({ id: "nb1" }),
    usePathname: () => mocks.pathname,
    useRouter: () => ({ replace: mocks.replace, push: mocks.push }),
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    confirmDialog: vi.fn(),
}));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn() } }));
vi.mock("@/lib/page-title", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/components/rename-notebook-dialog", () => ({ RenameNotebookDialog: () => null }));
vi.mock("@/components/retag-notebook-button", () => ({ RetagNotebookButton: () => null }));
vi.mock("@/components/notebook-scope-label", () => ({ NotebookScopeLabel: () => null }));
vi.mock("@/components/notebook-members-dialog", () => ({ NotebookMembersDialog: () => null }));
vi.mock("@/components/ui/back-button", () => ({ BackButton: () => <span>返回</span> }));

const mockNotebook: Notebook = {
    id: "nb1",
    name: "五年级数学",
    userId: "u1",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    role: "owner",
    dueReviewCount: 3,
    _count: { errorItems: 12 },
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

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.pathname = "/notebooks/nb1";
    mocks.get.mockResolvedValue(mockNotebook);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("NotebookWorkspaceLayout 三 Tab 工作台", () => {
    it("在错题本内展示 3 个 Tab 并正确高亮当前页", async () => {
        mocks.pathname = "/notebooks/nb1/study";
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <NotebookWorkspaceLayout>
                        <div data-testid="child">study-body</div>
                    </NotebookWorkspaceLayout>
                </LanguageProvider>,
            );
        });
        await flush();

        const nav = container.querySelector("nav");
        expect(nav).not.toBeNull();
        const links = [...nav!.querySelectorAll("a")];
        expect(links.map((a) => a.getAttribute("href"))).toEqual([
            "/notebooks/nb1",
            "/notebooks/nb1/study",
            "/notebooks/nb1/exams",
        ]);
        expect(links.map((a) => a.textContent)).toEqual([
            translations.zh.notebooks.tabs.list,
            translations.zh.notebooks.tabs.study,
            translations.zh.notebooks.tabs.exams,
        ]);
        expect(links[0].getAttribute("aria-current")).toBeNull();
        expect(links[1].getAttribute("aria-current")).toBe("page");
        expect(links[2].getAttribute("aria-current")).toBeNull();
    });

    it("录题页 /notebooks/[id]/add 放行独立渲染，不套用三 Tab 导航", async () => {
        mocks.pathname = "/notebooks/nb1/add";
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <NotebookWorkspaceLayout>
                        <div data-testid="add-form">add-body</div>
                    </NotebookWorkspaceLayout>
                </LanguageProvider>,
            );
        });
        await flush();

        expect(container.querySelector('[data-testid="add-form"]')).not.toBeNull();
        expect(container.querySelector("nav")).toBeNull();
        expect(mocks.get).not.toHaveBeenCalled();
    });
});

describe("NotebookCard 待复习直达角标", () => {
    it("有待复习错题时展示角标，点击角标触发 onDueClick 且不冒泡到卡片 onClick", async () => {
        const onCardClick = vi.fn();
        const onDueClick = vi.fn();

        await act(async () => {
            root.render(
                <NotebookCard
                    name="五年级数学"
                    errorCount={12}
                    itemLabel="题"
                    dueReviewCount={3}
                    dueLabel={translations.zh.notebooks.dueBadge}
                    onClick={onCardClick}
                    onDueClick={onDueClick}
                />,
            );
        });

        const badge = container.querySelector("button");
        expect(badge).not.toBeNull();
        expect(badge!.textContent).toContain("待复习 3 题");

        act(() => badge!.click());
        expect(onDueClick).toHaveBeenCalledTimes(1);
        expect(onCardClick).not.toHaveBeenCalled();
    });

    it("待复习数为 0 时不展示角标", async () => {
        await act(async () => {
            root.render(
                <NotebookCard
                    name="五年级数学"
                    errorCount={12}
                    itemLabel="题"
                    dueReviewCount={0}
                    dueLabel={translations.zh.notebooks.dueBadge}
                    onClick={vi.fn()}
                    onDueClick={vi.fn()}
                />,
            );
        });

        expect(container.querySelector("button")).toBeNull();
    });
});

describe("NotebookEntryRedirect 旧一级路由智能分流", () => {
    it("仅有 1 个错题本时直接进入该错题本对应子路径", async () => {
        mocks.get.mockResolvedValue([mockNotebook]);
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <NotebookEntryRedirect targetSubpath="study?mode=review" />
                </LanguageProvider>,
            );
        });
        await flush();

        expect(mocks.replace).toHaveBeenCalledWith("/notebooks/nb1/study?mode=review");
    });

    it("有多个错题本时跳转到错题本列表页", async () => {
        mocks.get.mockResolvedValue([mockNotebook, { ...mockNotebook, id: "nb2", name: "五年级英语" }]);
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <NotebookEntryRedirect targetSubpath="exams" />
                </LanguageProvider>,
            );
        });
        await flush();

        expect(mocks.replace).toHaveBeenCalledWith("/notebooks");
    });
});
