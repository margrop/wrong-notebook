// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotebookWorkspaceLayout from "@/app/notebooks/[id]/layout";
import { ErrorListToolbar } from "@/components/error-list/error-list-toolbar";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { MobileHeaderProvider, useMobileHeaderSlot } from "@/contexts/MobileHeaderContext";
import type { ErrorListFilters } from "@/lib/error-list/error-list-filters";
import { translations } from "@/lib/translations";
import type { Notebook } from "@/types/api";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    isMobile: true,
}));

vi.mock("next-auth/react", () => ({
    useSession: () => ({ status: "authenticated", data: { user: { id: "u1", role: "user" } } }),
}));
vi.mock("next/navigation", () => ({
    useParams: () => ({ id: "nb1" }),
    usePathname: () => "/notebooks/nb1",
    useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    confirmDialog: vi.fn(),
}));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn() } }));
vi.mock("@/lib/page-title", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/lib/hooks/use-mobile-viewport", () => ({ useMobileViewport: () => mocks.isMobile }));
vi.mock("@/components/rename-notebook-dialog", () => ({ RenameNotebookDialog: () => null }));
vi.mock("@/components/retag-notebook-button", () => ({ RetagNotebookButton: () => null }));
vi.mock("@/components/notebook-scope-label", () => ({ NotebookScopeLabel: () => null }));
vi.mock("@/components/notebook-members-dialog", () => ({ NotebookMembersDialog: () => null }));

const mockNotebook: Notebook = {
    id: "nb1",
    name: "高中英语",
    userId: "u1",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    role: "owner",
    _count: { errorItems: 1 },
};

function MockMobileHeaderShell({ children }: { children: React.ReactNode }) {
    const { setSlot } = useMobileHeaderSlot();
    return (
        <div>
            <header data-testid="mock-top-header">
                <div ref={setSlot} />
            </header>
            {children}
        </div>
    );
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

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.isMobile = true;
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

describe("手机端错题本紧凑布局", () => {
    it("手机端将错题本名称与「更多」按钮放入顶栏，移除独立 + 按钮并将添加错题收入菜单", async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <MobileHeaderProvider>
                        <MockMobileHeaderShell>
                            <NotebookWorkspaceLayout>
                                <div data-testid="notebook-body">列表内容</div>
                            </NotebookWorkspaceLayout>
                        </MockMobileHeaderShell>
                    </MobileHeaderProvider>
                </LanguageProvider>,
            );
        });
        await flush();

        const header = container.querySelector('[data-testid="mock-top-header"]')!;
        expect(header.querySelector("h1")?.textContent).toBe("高中英语");
        expect(header.querySelector(`button[aria-label="${translations.zh.common.back}"]`)).not.toBeNull();
        expect(header.querySelector('[data-testid="notebook-header-more"]')).not.toBeNull();
        // 主区域不再渲染占空间的桌面 PageHeader（h1）与独立外层添加按钮
        expect(container.querySelector("main h1")).toBeNull();
        expect(container.querySelector('a[href="/notebooks/nb1/add"]')).toBeNull();

        // 打开顶栏「更多」菜单，第一项应包含「添加错题」并可跳转
        const moreButton = header.querySelector<HTMLButtonElement>('[data-testid="notebook-header-more"]')!;
        await act(async () => {
            moreButton.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
            moreButton.click();
        });
        await flush();

        const addMenuItem = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
            item.textContent?.includes(translations.zh.notebooks.addError),
        );
        expect(addMenuItem).toBeDefined();
        await act(async () => {
            addMenuItem!.click();
        });
        expect(mocks.push).toHaveBeenCalledWith("/notebooks/nb1/add");
    });

    it("手机端工具栏搜索框与纯图标筛选按钮位于同一行，按钮无文字但保留无障碍标签", async () => {
        const onOpenMobileFilters = vi.fn();
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ErrorListToolbar
                        search=""
                        onSearchChange={vi.fn()}
                        onSearchSubmit={vi.fn()}
                        mastery="all"
                        timeRange="all"
                        onMasteryChange={vi.fn()}
                        onTimeRangeChange={vi.fn()}
                        filters={{ search: "", mastery: "all", timeRange: "all", tag: null, gradeSemester: "", chapter: "", paperLevel: "all", questionTypes: [] } satisfies ErrorListFilters}
                        activeFilterCount={0}
                        desktopFiltersOpen={false}
                        onToggleDesktopFilters={vi.fn()}
                        onPrint={vi.fn()}
                        selectMode={false}
                        onToggleSelectMode={vi.fn()}
                        simpleMode
                        onOpenMobileFilters={onOpenMobileFilters}
                        savedViews={[]}
                        onApplySavedView={vi.fn()}
                        onSaveSavedView={vi.fn()}
                        onDeleteSavedView={vi.fn()}
                        pageSize={20}
                        onPageSizeChange={vi.fn()}
                    />
                </LanguageProvider>,
            );
        });

        const toolbar = container.firstElementChild as HTMLElement;
        expect(toolbar.className).toContain("flex");
        expect(toolbar.className).not.toContain("flex-col");

        const mobileFilterBtn = container.querySelector<HTMLButtonElement>('[data-testid="mobile-filters-toggle"]')!;
        expect(mobileFilterBtn).not.toBeNull();
        expect(mobileFilterBtn.getAttribute("aria-label")).toBe(translations.zh.notebook.filtersTitle);
        expect(mobileFilterBtn.textContent?.trim()).toBe("");

        await act(async () => {
            mobileFilterBtn.click();
        });
        expect(onOpenMobileFilters).toHaveBeenCalledTimes(1);
    });
});
