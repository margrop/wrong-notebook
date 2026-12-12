// @vitest-environment jsdom
/**
 * 错题本详情删除入口按角色收敛：所有者或管理员显示，可编辑成员不显示
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotebookWorkspaceLayout from "@/app/notebooks/[id]/layout";
import NotebookDetailPage from "@/app/notebooks/[id]/page";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import type { Notebook } from "@/types/api";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    session: { status: "authenticated", data: { user: { role: "user" } } },
}));

vi.mock("next-auth/react", () => ({ useSession: () => mocks.session }));
vi.mock("next/navigation", () => ({
    useParams: () => ({ id: "nb1" }),
    usePathname: () => "/notebooks/nb1",
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    confirmDialog: vi.fn(),
}));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn() } }));
vi.mock("@/lib/page-title", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/components/error-list", () => ({ ErrorList: () => null }));
vi.mock("@/components/rename-notebook-dialog", () => ({ RenameNotebookDialog: () => null }));
vi.mock("@/components/retag-notebook-button", () => ({ RetagNotebookButton: () => null }));
vi.mock("@/components/notebook-scope-label", () => ({ NotebookScopeLabel: () => null }));
vi.mock("@/components/notebook-members-dialog", () => ({ NotebookMembersDialog: () => null }));
vi.mock("@/components/ui/back-button", () => ({ BackButton: () => <span>返回</span> }));

const notebook: Notebook = {
    id: "nb1",
    name: "我的错题本",
    userId: "u1",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    role: "owner",
    _count: { errorItems: 3 },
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

async function hasDeleteMenuItem(): Promise<boolean> {
    const trigger = container.querySelector<HTMLButtonElement>('[data-testid="notebook-header-more"]');
    if (!trigger) return false;
    await act(async () => {
        trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
        trigger.click();
    });
    await flush();
    return [...document.body.querySelectorAll('[role="menuitem"]')].some((item) =>
        item.textContent?.includes(translations.zh.common.delete));
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.get.mockResolvedValue(notebook);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("错题本删除入口按角色显示", () => {
    it("学生所有者保留删除按钮", async () => {
        mocks.session = { status: "authenticated", data: { user: { role: "user" } } };
        await act(async () => root.render(<LanguageProvider><NotebookWorkspaceLayout><NotebookDetailPage /></NotebookWorkspaceLayout></LanguageProvider>));
        await flush();

        expect(container.textContent).toContain(notebook.name);
        expect(await hasDeleteMenuItem()).toBe(true);
    });

    it("可编辑共享成员看不到删除按钮", async () => {
        mocks.session = { status: "authenticated", data: { user: { role: "user" } } };
        mocks.get.mockResolvedValue({ ...notebook, role: "edit" });
        await act(async () => root.render(<LanguageProvider><NotebookWorkspaceLayout><NotebookDetailPage /></NotebookWorkspaceLayout></LanguageProvider>));
        await flush();

        expect(container.textContent).toContain(notebook.name);
        expect(await hasDeleteMenuItem()).toBe(false);
    });

    it("管理员所有者保留删除按钮", async () => {
        mocks.session = { status: "authenticated", data: { user: { role: "admin" } } };
        await act(async () => root.render(<LanguageProvider><NotebookWorkspaceLayout><NotebookDetailPage /></NotebookWorkspaceLayout></LanguageProvider>));
        await flush();

        expect(container.textContent).toContain(notebook.name);
        expect(await hasDeleteMenuItem()).toBe(true);
    });
});
