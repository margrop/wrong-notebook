// @vitest-environment jsdom
/**
 * 管理员切换学生账户视角时，顶部常驻提示条应立即出现，无需手动刷新页面。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminViewAsBanner, notifyAdminViewAsChanged } from "@/components/admin/admin-view-as-banner";
import { LanguageProvider } from "@/contexts/LanguageContext";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    delete: vi.fn(),
    pathname: "/admin/user/u2",
}));

vi.mock("next/navigation", () => ({
    usePathname: () => mocks.pathname,
}));
vi.mock("@/lib/api-client", () => ({
    apiClient: { get: mocks.get, delete: mocks.delete },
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
    act(() => root.render(
        <LanguageProvider>
            <AdminViewAsBanner />
        </LanguageProvider>,
    ));
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.pathname = "/admin/user/u2";
});

afterEach(async () => {
    await act(async () => root?.unmount());
    container?.remove();
    vi.unstubAllGlobals();
});

describe("AdminViewAsBanner 即时同步", () => {
    it("进入学生账户后无需刷新页面即可立即显示顶部提示条", async () => {
        mocks.get.mockResolvedValueOnce({ target: null });
        mount();
        await flush();

        expect(container.textContent).toBe("");

        act(() => {
            notifyAdminViewAsChanged({ id: "u2", name: "Bill", email: "bill@example.com" });
        });

        expect(container.textContent).toContain("正在以 Bill 的身份查看");
    });

    it("收到无参变更通知时重新拉取服务端状态并显示提示条", async () => {
        mocks.get
            .mockResolvedValueOnce({ target: null })
            .mockResolvedValueOnce({ target: { id: "u2", name: "Bill", email: "bill@example.com" } });
        mount();
        await flush();

        expect(container.textContent).toBe("");

        act(() => {
            notifyAdminViewAsChanged();
        });
        await flush();

        expect(mocks.get).toHaveBeenCalledTimes(2);
        expect(container.textContent).toContain("正在以 Bill 的身份查看");
    });
});
