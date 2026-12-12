// @vitest-environment jsdom
/**
 * 页头管理员身份切换菜单与路由回退规则测试
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAccountSwitcher } from "@/components/admin/admin-account-switcher";
import { AdminViewAsProvider } from "@/contexts/AdminViewAsContext";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { resolveViewAsRedirectPath } from "@/lib/admin-view-as";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
    session: {
        status: "authenticated" as const,
        data: { user: { id: "admin-1", name: "Parent", email: "parent@example.com", role: "admin" } },
    },
}));

vi.mock("next-auth/react", () => ({
    useSession: () => mocks.session,
}));
vi.mock("@/lib/api-client", () => ({
    apiClient: { get: mocks.get, post: mocks.post, delete: mocks.delete },
}));
vi.mock("@/lib/feedback", () => ({
    toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));
vi.mock("@/lib/frontend-logger", () => ({
    frontendLogger: { warn: vi.fn(), error: vi.fn() },
}));

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 0);
        await promise;
    });
}

function mount() {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
        root.render(
            <LanguageProvider>
                <AdminViewAsProvider>
                    <AdminAccountSwitcher userName="Parent" userEmail="parent@example.com" />
                </AdminViewAsProvider>
            </LanguageProvider>,
        );
    });
}

function openDropdown(trigger: HTMLElement) {
    act(() => {
        trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: false, pointerType: "mouse" }));
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    if (typeof PointerEvent === "undefined") {
        vi.stubGlobal("PointerEvent", MouseEvent);
    }
});

afterEach(async () => {
    await act(async () => root?.unmount());
    container?.remove();
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
});

describe("resolveViewAsRedirectPath", () => {
    it("资源详情页返回对应列表页，顶层页面返回 null", () => {
        expect(resolveViewAsRedirectPath("/notebooks/nb-1")).toBe("/notebooks");
        expect(resolveViewAsRedirectPath("/notebooks/nb-1/add")).toBe("/notebooks");
        expect(resolveViewAsRedirectPath("/error-items/err-1")).toBe("/notebooks");
        expect(resolveViewAsRedirectPath("/exams/ex-1")).toBe("/exams");
        expect(resolveViewAsRedirectPath("/import-tasks/t-1")).toBe("/import-tasks");
        expect(resolveViewAsRedirectPath("/import-batches/b-1")).toBe("/import-tasks");
        expect(resolveViewAsRedirectPath("/admin/user/u-1")).toBe("/notebooks");

        expect(resolveViewAsRedirectPath("/")).toBeNull();
        expect(resolveViewAsRedirectPath("/notebooks")).toBeNull();
        expect(resolveViewAsRedirectPath("/stats")).toBeNull();
        expect(resolveViewAsRedirectPath("/review")).toBeNull();
        expect(resolveViewAsRedirectPath("/practice")).toBeNull();
        expect(resolveViewAsRedirectPath("/admin")).toBeNull();
    });

    it("带单账号资源 ID 查询参数的页面返回清理参数后的安全路径", () => {
        expect(resolveViewAsRedirectPath("/", "?notebook=nb-1")).toBe("/");
        expect(resolveViewAsRedirectPath("/practice", "?id=err-1")).toBe("/practice");
        expect(resolveViewAsRedirectPath("/practice", "?questionId=q-1")).toBe("/practice");
        expect(resolveViewAsRedirectPath("/review", "?itemId=err-1&session=1")).toBe("/review");
        expect(resolveViewAsRedirectPath("/stats", "?subject=nb-1")).toBe("/stats");
        expect(resolveViewAsRedirectPath("/print-preview", "?ids=err-1,err-2")).toBe("/notebooks");
        expect(resolveViewAsRedirectPath("/print-preview", "?selection=tok-1")).toBe("/notebooks");
        expect(resolveViewAsRedirectPath("/stats", "?range=7d")).toBeNull();
    });
});

describe("AdminAccountSwitcher", () => {
    it("挂载时不主动拉取用户列表，仅在打开菜单时懒加载", async () => {
        mocks.get.mockResolvedValueOnce({ target: null });
        mount();
        await flush();

        expect(mocks.get).toHaveBeenCalledTimes(1);
        expect(mocks.get).toHaveBeenCalledWith("/api/admin/view-as");

        mocks.get.mockResolvedValueOnce([
            { id: "child-1", name: "老大", email: "c1@example.com" },
            { id: "child-2", name: "老二", email: "c2@example.com" },
        ]);

        const trigger = container.querySelector<HTMLButtonElement>('[data-testid="admin-account-switcher-trigger"]')!;
        openDropdown(trigger);
        await flush();

        expect(mocks.get).toHaveBeenCalledWith("/api/admin/users?scope=switchable");
        expect(document.body.textContent).toContain("老大");
        expect(document.body.textContent).toContain("c1@example.com");
        expect(document.body.textContent).toContain("老二");
    });

    it("在顶层页面切换孩子账号时调用 view-as 接口并原地刷新", async () => {
        const reloadSpy = vi.fn();
        Object.defineProperty(window, "location", {
            value: { ...window.location, pathname: "/stats", reload: reloadSpy },
            configurable: true,
        });
        mocks.get.mockResolvedValueOnce({ target: null });
        mocks.get.mockResolvedValueOnce([{ id: "child-1", name: "老大", email: "c1@example.com" }]);
        mocks.post.mockResolvedValueOnce({ target: { id: "child-1", name: "老大", email: "c1@example.com" } });

        mount();
        await flush();

        openDropdown(container.querySelector('[data-testid="admin-account-switcher-trigger"]')!);
        await flush();

        const item = document.querySelector<HTMLElement>('[data-testid="switch-account-child-1"]')!;
        await act(async () => {
            item.click();
            await flush();
        });

        expect(mocks.post).toHaveBeenCalledWith("/api/admin/view-as", { userId: "child-1" });
        expect(window.sessionStorage.getItem("admin-view-as-target")).toContain("老大");
        expect(mocks.toastSuccess).toHaveBeenCalled();
        expect(reloadSpy).toHaveBeenCalledTimes(1);
    });

    it("在详情页切换孩子账号时跳转到对应列表页避免原资源 ID 404", async () => {
        const assignSpy = vi.fn();
        Object.defineProperty(window, "location", {
            value: { ...window.location, pathname: "/error-items/err-99", assign: assignSpy },
            configurable: true,
        });
        mocks.get.mockResolvedValueOnce({ target: null });
        mocks.get.mockResolvedValueOnce([{ id: "child-2", name: "老二", email: "c2@example.com" }]);
        mocks.post.mockResolvedValueOnce({ target: { id: "child-2", name: "老二", email: "c2@example.com" } });

        mount();
        await flush();

        openDropdown(container.querySelector('[data-testid="admin-account-switcher-trigger"]')!);
        await flush();

        const item = document.querySelector<HTMLElement>('[data-testid="switch-account-child-2"]')!;
        await act(async () => {
            item.click();
            await flush();
        });

        expect(assignSpy).toHaveBeenCalledWith("/notebooks");
    });

    it("处于 view-as 状态时显示琥珀圆点与退回管理员按钮，点击后退出并清除状态", async () => {
        const reloadSpy = vi.fn();
        Object.defineProperty(window, "location", {
            value: { ...window.location, pathname: "/notebooks", reload: reloadSpy },
            configurable: true,
        });
        mocks.get.mockResolvedValueOnce({ target: { id: "child-1", name: "老大", email: "c1@example.com" } });
        mocks.get.mockResolvedValueOnce([{ id: "child-1", name: "老大", email: "c1@example.com" }]);
        mocks.delete.mockResolvedValueOnce({ target: null });

        mount();
        await flush();

        expect(container.querySelector('[data-testid="admin-view-as-indicator"]')).not.toBeNull();

        openDropdown(container.querySelector('[data-testid="admin-account-switcher-trigger"]')!);
        await flush();

        const exitItem = document.querySelector<HTMLElement>('[data-testid="switch-account-exit"]')!;
        expect(exitItem).not.toBeNull();
        expect(exitItem.textContent).toContain("退回管理员");

        await act(async () => {
            exitItem.click();
            await flush();
        });

        expect(mocks.delete).toHaveBeenCalledWith("/api/admin/view-as");
        expect(window.sessionStorage.getItem("admin-view-as-target")).toBeNull();
        expect(reloadSpy).toHaveBeenCalledTimes(1);
    });

    it("无学生账号与加载失败时展示空态或可重试提示", async () => {
        mocks.get.mockResolvedValueOnce({ target: null });
        mocks.get.mockRejectedValueOnce(new Error("network"));

        mount();
        await flush();

        openDropdown(container.querySelector('[data-testid="admin-account-switcher-trigger"]')!);
        await flush();

        expect(document.body.textContent).toContain("加载账号列表失败");

        mocks.get.mockResolvedValueOnce([]);
        const retryItem = [...document.querySelectorAll('[role="menuitem"]')].find((el) =>
            el.textContent?.includes("加载账号列表失败"),
        ) as HTMLElement;
        await act(async () => {
            retryItem.click();
            await flush();
        });

        expect(document.body.textContent).toContain("暂无可切换的学生账号");
    });
});
