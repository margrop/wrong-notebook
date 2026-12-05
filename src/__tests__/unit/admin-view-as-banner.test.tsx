// @vitest-environment jsdom
/**
 * 管理员 view-as 会话级状态：
 * - 切换学生账户后立即写入会话级状态，顶部横幅立刻常驻且无需刷新；
 * - 整页跳转或重载后首屏可从 sessionStorage 同步恢复；
 * - 普通重渲染不重复请求接口、不丢失状态；仅退出查看才清除。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminViewAsBanner } from "@/components/admin/admin-view-as-banner";
import { AdminViewAsProvider, useAdminViewAs } from "@/contexts/AdminViewAsContext";
import { LanguageProvider } from "@/contexts/LanguageContext";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    delete: vi.fn(),
    session: {
        status: "authenticated" as "authenticated" | "unauthenticated" | "loading",
        data: { user: { id: "admin-1", role: "admin" } } as { user: { id: string; role: string } } | null,
    },
}));

vi.mock("next-auth/react", () => ({
    useSession: () => mocks.session,
}));
vi.mock("@/lib/api-client", () => ({
    apiClient: { get: mocks.get, delete: mocks.delete },
}));
vi.mock("@/lib/frontend-logger", () => ({
    frontendLogger: { warn: vi.fn(), error: vi.fn() },
}));

function SwitchTrigger() {
    const { setViewingAs } = useAdminViewAs();
    return (
        <button
            type="button"
            data-testid="switch-bill"
            onClick={() => setViewingAs({ id: "u2", name: "Bill", email: "bill@example.com" })}
        >
            Switch
        </button>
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

function mount() {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(
        <LanguageProvider>
            <AdminViewAsProvider>
                <AdminViewAsBanner />
                <SwitchTrigger />
            </AdminViewAsProvider>
        </LanguageProvider>,
    ));
}

beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.session = {
        status: "authenticated",
        data: { user: { id: "admin-1", role: "admin" } },
    };
});

afterEach(async () => {
    await act(async () => root?.unmount());
    container?.remove();
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
});

describe("AdminViewAsProvider 与顶部横幅", () => {
    it("切换身份后立即显示横幅并写入 sessionStorage，且不再重复请求接口", async () => {
        mocks.get.mockResolvedValueOnce({ target: null });
        mount();
        await flush();

        expect(container.textContent).not.toContain("正在以 Bill 的身份查看");
        expect(mocks.get).toHaveBeenCalledTimes(1);

        const btn = container.querySelector('[data-testid="switch-bill"]') as HTMLButtonElement;
        act(() => btn.click());

        expect(container.textContent).toContain("正在以 Bill 的身份查看");
        expect(window.sessionStorage.getItem("admin-view-as-target")).toContain("Bill");
        expect(mocks.get).toHaveBeenCalledTimes(1);
    });

    it("整页跳转后首屏从 sessionStorage 同步恢复，不被旧响应清空", async () => {
        window.sessionStorage.setItem(
            "admin-view-as-target",
            JSON.stringify({ id: "u2", name: "Bill", email: "bill@example.com" }),
        );
        // 模拟服务端接口尚未返回时的首屏状态
        let resolveSync!: (value: { target: { id: string; name: string; email: string } | null }) => void;
        mocks.get.mockImplementationOnce(() => new Promise((resolve) => {
            resolveSync = resolve;
        }));

        mount();

        // 接口还没返回，横幅就已经常驻显示
        expect(container.textContent).toContain("正在以 Bill 的身份查看");

        resolveSync({ target: { id: "u2", name: "Bill", email: "bill@example.com" } });
        await flush();
        expect(container.textContent).toContain("正在以 Bill 的身份查看");
    });

    it("点击退出查看时调用接口并清除会话级状态与 sessionStorage", async () => {
        mocks.get.mockResolvedValueOnce({ target: { id: "u2", name: "Bill", email: "bill@example.com" } });
        mocks.delete.mockResolvedValueOnce({ target: null });
        const reloadSpy = vi.fn();
        Object.defineProperty(window, "location", {
            value: { ...window.location, reload: reloadSpy },
            configurable: true,
        });

        mount();
        await flush();
        expect(container.textContent).toContain("正在以 Bill 的身份查看");

        const exitBtn = [...container.querySelectorAll("button")].find((button) =>
            button.textContent?.includes("退出查看"));
        expect(exitBtn).toBeTruthy();

        await act(async () => {
            exitBtn!.click();
            await flush();
        });

        expect(mocks.delete).toHaveBeenCalledWith("/api/admin/view-as");
        expect(window.sessionStorage.getItem("admin-view-as-target")).toBeNull();
        expect(container.textContent).not.toContain("正在以 Bill 的身份查看");
        expect(reloadSpy).toHaveBeenCalledTimes(1);
    });
});
