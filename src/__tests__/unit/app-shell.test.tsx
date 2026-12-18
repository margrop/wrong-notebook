// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    signOut: vi.fn(),
    shareCurrentPage: vi.fn().mockResolvedValue("clipboard"),
    apiGet: vi.fn().mockResolvedValue({ aiProvider: "minimax" }),
    confirmDialog: vi.fn(),
    sessionRole: "user" as "user" | "admin",
    adminOwnNotebookEnabled: undefined as boolean | undefined,
    viewingAs: null as { id: string; name: string; email: string } | null,
    delegation: undefined as {
        endpoint: string;
        accountsUrl: string;
        ownerLabel: string;
        returnLabel: string;
        target: { id: string; name: string | null; email: string } | null;
    } | undefined,
    hideOwnNotebook: false,
}));

vi.mock("next/navigation", () => ({
    usePathname: () => "/",
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next-auth/react", () => ({
    signOut: mocks.signOut,
    useSession: () => ({
        status: "authenticated",
        data: { user: { id: "u1", name: "Tester", email: "tester@example.test", role: mocks.sessionRole } },
    }),
}));
vi.mock("@/lib/share-page", () => ({ shareCurrentPage: mocks.shareCurrentPage }));
vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.apiGet, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }, confirmDialog: mocks.confirmDialog }));
vi.mock("@/lib/hooks/use-account-capabilities", () => ({
    useAccountCapabilities: () => ({
        capabilities: {
            ...(mocks.delegation ? { viewAs: mocks.delegation } : {}),
            ...(mocks.hideOwnNotebook ? { hideOwnNotebook: true } : {}),
        },
        loading: false,
    }),
}));
vi.mock("@/lib/hooks/use-eula-gate", () => ({ useEulaGate: () => ({ pending: false, status: null, accept: vi.fn() }) }));
vi.mock("@/lib/hooks/use-page-telemetry", () => ({ usePageTelemetry: vi.fn() }));
vi.mock("@/lib/hooks/use-setup-redirect", () => ({ useSetupRedirect: vi.fn() }));
vi.mock("@/lib/hooks/use-import-tasks", () => ({ useImportTaskList: () => ({ data: null }) }));
vi.mock("@/contexts/AdminViewAsContext", () => {
    const useViewAs = () => ({ viewingAs: mocks.viewingAs, switchViewingAs: vi.fn(), exitViewingAs: vi.fn(), exiting: false });
    return { useAdminViewAs: useViewAs, useAccountViewAs: useViewAs };
});
vi.mock("@/contexts/NavigationPreferencesContext", () => ({
    useNavigationPreferences: () => ({ fourth: "exams", adminOwnNotebookEnabled: mocks.adminOwnNotebookEnabled }),
}));
vi.mock("@/contexts/ThemeContext", () => ({ useTheme: () => ({ preference: "system", theme: "light", setPreference: vi.fn() }) }));
vi.mock("@/contexts/QuestionNumberingContext", () => ({ useQuestionNumbering: () => ({ numbering: "shortId", setNumbering: vi.fn() }) }));
vi.mock("@/contexts/TimeZoneContext", () => ({ useTimeZone: () => ({ timeZone: "Asia/Shanghai", setTimeZone: vi.fn() }) }));
vi.mock("@/components/settings/account-settings", () => ({ AccountSettings: () => <div data-testid="account-settings" /> }));
vi.mock("@/components/settings/ai-consent-setting", () => ({ AiConsentSetting: () => <div data-testid="ai-consent-setting" /> }));
vi.mock("@/components/settings/general-settings", () => ({ GeneralSettings: () => <div data-testid="general-settings" /> }));
vi.mock("@/components/settings/paper-group-settings", () => ({ PaperGroupSettings: () => <div data-testid="paper-group-settings" /> }));
vi.mock("@/components/settings/question-type-settings", () => ({ QuestionTypeSettings: () => <div data-testid="question-type-settings" /> }));

import { AppShell } from "@/components/app-shell";
import { AccountLogoutSetting } from "@/components/settings/account-logout-setting";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { STUDENT_ADVANCED_TOOLS_STORAGE_KEY } from "@/lib/hooks/use-student-simple-mode";
import { translations } from "@/lib/translations";

let container: HTMLDivElement;
let root: Root;
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.sessionRole = "user";
    mocks.adminOwnNotebookEnabled = undefined;
    mocks.viewingAs = null;
    mocks.delegation = undefined;
    mocks.hideOwnNotebook = false;
    mocks.confirmDialog.mockResolvedValue(true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

async function flush() {
    const { promise, resolve } = Promise.withResolvers<void>();
    await act(async () => {
        setTimeout(resolve, 0);
        await promise;
    });
}

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
    else delete (navigator as unknown as Record<string, unknown>).clipboard;
});

describe("AppShell 顶栏与设置退出入口", () => {
    it("右上角展示分享按钮且不再展示退出按钮，点击分享触发分享逻辑", async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AppShell>
                        <div>content</div>
                    </AppShell>
                </LanguageProvider>,
            );
        });

        const header = container.querySelector("header")!;
        const shareButton = header.querySelector<HTMLButtonElement>('button[aria-label="分享"]');
        const logoutButton = header.querySelector('button[title*="退出"]');

        expect(shareButton).not.toBeNull();
        expect(logoutButton).toBeNull();

        await act(async () => {
            shareButton!.click();
        });
        expect(mocks.shareCurrentPage).toHaveBeenCalledTimes(1);
        expect(mocks.shareCurrentPage).toHaveBeenCalledWith(expect.objectContaining({
            onWeChatGuide: expect.any(Function),
            onManualCopy: expect.any(Function),
        }));
    });

    it("无法调用系统分享与自动复制时展示内置弹窗，全选完整链接并提供复制按钮", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText },
            configurable: true,
            writable: true,
        });
        const shareUrl = "http://192.168.1.88:3000/error-items/abc";
        mocks.shareCurrentPage.mockImplementationOnce(async (options: { onManualCopy?: (payload: { url: string; title: string }) => void }) => {
            options.onManualCopy?.({ url: shareUrl, title: "错题详情" });
            return "prompt";
        });

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AppShell>
                        <div>content</div>
                    </AppShell>
                </LanguageProvider>,
            );
        });

        const header = container.querySelector("header")!;
        const shareButton = header.querySelector<HTMLButtonElement>('button[aria-label="分享"]')!;
        await act(async () => {
            shareButton.click();
        });
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 10));
        });

        const dialog = document.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog!.textContent).toContain("分享链接");

        const input = dialog!.querySelector<HTMLInputElement>("input[readonly]")!;
        expect(input.value).toBe(shareUrl);
        expect(input.selectionStart).toBe(0);
        expect(input.selectionEnd).toBe(shareUrl.length);

        const copyButton = [...dialog!.querySelectorAll("button")].find((btn) => btn.textContent?.includes("复制链接"));
        expect(copyButton).toBeDefined();
        await act(async () => {
            copyButton!.click();
        });
        expect(writeText).toHaveBeenCalledWith(shareUrl);

        const closeButton = [...dialog!.querySelectorAll("button")].find((btn) => btn.textContent?.trim() === "关闭");
        expect(closeButton).toBeDefined();
        await act(async () => {
            closeButton!.click();
        });
        expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    it("微信浏览器引导回调触发后展示引导浮层并支持关闭", async () => {
        mocks.shareCurrentPage.mockImplementationOnce(async (options: { onWeChatGuide?: (payload: { url: string; title: string; copied: boolean }) => void }) => {
            options.onWeChatGuide?.({ url: "https://notebook.example.test/errors/1", title: "错题", copied: true });
            return "wechat-guide";
        });

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AppShell>
                        <div>content</div>
                    </AppShell>
                </LanguageProvider>,
            );
        });

        const header = container.querySelector("header")!;
        const shareButton = header.querySelector<HTMLButtonElement>('button[aria-label="分享"]')!;
        await act(async () => {
            shareButton.click();
        });

        const dialog = document.querySelector('[role="dialog"][aria-label="在微信中分享"]');
        expect(dialog).not.toBeNull();
        expect(dialog!.textContent).toContain("链接已复制到剪贴板");

        const closeButton = [...dialog!.querySelectorAll("button")].find((btn) => btn.textContent?.includes("知道了"));
        expect(closeButton).toBeDefined();
        await act(async () => {
            closeButton!.click();
        });
        expect(document.querySelector('[role="dialog"][aria-label="在微信中分享"]')).toBeNull();
    });

    it("学生账号打开设置默认展示极简单页并可直接点击退出登录", async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AppShell>
                        <div>content</div>
                    </AppShell>
                </LanguageProvider>,
            );
        });

        const settingsTrigger = [...container.querySelectorAll("button")].find((btn) => btn.textContent?.includes("设置"));
        expect(settingsTrigger).toBeDefined();

        await act(async () => {
            settingsTrigger!.click();
        });

        expect(document.querySelector('[data-testid="student-simple-settings"]')).not.toBeNull();
        expect(document.querySelectorAll('[role="tab"]').length).toBe(0);

        const logoutButton = [...document.querySelectorAll('[role="dialog"] button')].find((btn) => btn.textContent?.includes("退出登录")) as HTMLButtonElement | undefined;
        expect(logoutButton).toBeDefined();

        await act(async () => {
            logoutButton!.click();
        });
        await flush();
        expect(mocks.confirmDialog).toHaveBeenCalledWith(translations.zh.app.logoutConfirm, { destructive: true });
        expect(mocks.signOut).toHaveBeenCalledWith({ callbackUrl: "/login" });
    });

    it("管理员打开设置并切换到账户标签页后可点击退出登录", async () => {
        mocks.sessionRole = "admin";
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AppShell>
                        <div>content</div>
                    </AppShell>
                </LanguageProvider>,
            );
        });

        const settingsTrigger = [...container.querySelectorAll("button")].find((btn) => btn.textContent?.includes("设置"));
        expect(settingsTrigger).toBeDefined();

        await act(async () => {
            settingsTrigger!.click();
        });

        const accountTab = [...document.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent?.includes("账户")) as HTMLElement | undefined;
        expect(accountTab).toBeDefined();

        await act(async () => {
            accountTab!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
            accountTab!.click();
        });

        const logoutButton = [...document.querySelectorAll('[role="dialog"] button')].find((btn) => btn.textContent?.includes("退出登录")) as HTMLButtonElement | undefined;
        expect(logoutButton).toBeDefined();

        await act(async () => {
            logoutButton!.click();
        });
        await flush();
        expect(mocks.confirmDialog).toHaveBeenCalledWith(translations.zh.app.logoutConfirm, { destructive: true });
        expect(mocks.signOut).toHaveBeenCalledWith({ callbackUrl: "/login" });
    });

    it("AccountLogoutSetting 点击退出按钮先确认再触发 signOut", async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AccountLogoutSetting />
                </LanguageProvider>,
            );
        });

        const button = container.querySelector("button")!;
        await act(async () => button.click());
        await flush();
        expect(mocks.confirmDialog).toHaveBeenCalledWith(translations.zh.app.logoutConfirm, { destructive: true });
        expect(mocks.signOut).toHaveBeenCalledWith({ callbackUrl: "/login" });
    });

    it("AccountLogoutSetting 取消确认时不退出", async () => {
        mocks.confirmDialog.mockResolvedValueOnce(false);
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AccountLogoutSetting />
                </LanguageProvider>,
            );
        });

        const button = container.querySelector("button")!;
        await act(async () => button.click());
        await flush();
        expect(mocks.confirmDialog).toHaveBeenCalledTimes(1);
        expect(mocks.signOut).not.toHaveBeenCalled();
    });

    it("仅管理员在页头展示身份切换菜单入口，普通用户不展示", async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AppShell>
                        <div>content</div>
                    </AppShell>
                </LanguageProvider>,
            );
        });
        expect(container.querySelector('[data-testid="admin-account-switcher-trigger"]')).toBeNull();

        mocks.sessionRole = "admin";
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AppShell>
                        <div>content</div>
                    </AppShell>
                </LanguageProvider>,
            );
        });
        expect(container.querySelector('[data-testid="admin-account-switcher-trigger"]')).not.toBeNull();
    });

    it.each([
        { role: "admin", delegation: false, hideOwn: false, enabled: undefined, viewingStudent: false, advanced: false, expected: ["/", "/banks"], firstLabel: "首页", logoHref: "/" },
        { role: "admin", delegation: false, hideOwn: false, enabled: true, viewingStudent: false, advanced: false, expected: ["/", "/notebooks", "/stats", "/banks"], firstLabel: "录入", logoHref: "/" },
        { role: "admin", delegation: false, hideOwn: false, enabled: false, viewingStudent: false, advanced: false, expected: ["/", "/banks"], firstLabel: "首页", logoHref: "/" },
        { role: "admin", delegation: false, hideOwn: false, enabled: false, viewingStudent: true, advanced: false, expected: ["/", "/notebooks", "/stats", "/banks"], firstLabel: "录入", logoHref: "/" },
        { role: "user", delegation: false, hideOwn: false, enabled: false, viewingStudent: false, advanced: false, expected: ["/", "/notebooks", "/stats"], firstLabel: "录入", logoHref: "/" },
        { role: "user", delegation: false, hideOwn: false, enabled: false, viewingStudent: false, advanced: true, expected: ["/", "/notebooks", "/stats"], firstLabel: "录入", logoHref: "/" },
        { role: "user", delegation: true, hideOwn: false, enabled: false, viewingStudent: false, advanced: false, expected: ["/", "/notebooks", "/stats", "/banks"], firstLabel: "录入", logoHref: "/" },
        { role: "user", delegation: true, hideOwn: true, enabled: false, viewingStudent: false, advanced: false, expected: ["/", "/banks"], firstLabel: "首页", logoHref: "/" },
        { role: "user", delegation: true, hideOwn: true, enabled: false, viewingStudent: true, advanced: false, expected: ["/", "/notebooks", "/stats", "/banks"], firstLabel: "录入", logoHref: "/" },
    ] as const)("按当前身份显示桌面顶部与手机底部导航（$role / parent=$delegation / hideOwn=$hideOwn / $enabled / $viewingStudent / $advanced）", async ({ role, delegation, hideOwn, enabled, viewingStudent, advanced, expected, firstLabel, logoHref }) => {
        mocks.sessionRole = role;
        mocks.adminOwnNotebookEnabled = enabled;
        mocks.hideOwnNotebook = hideOwn;
        if (delegation) {
            mocks.delegation = {
                endpoint: "/api/parent/view-as",
                accountsUrl: "/api/parent/children",
                ownerLabel: "家长",
                returnLabel: "返回家长账号",
                target: viewingStudent ? { id: "child-1", name: "孩子", email: "child@example.test" } : null,
            };
        }
        if (viewingStudent && role === "admin") mocks.viewingAs = { id: "student", name: "学生", email: "student@example.test" };
        if (advanced) localStorage.setItem(STUDENT_ADVANCED_TOOLS_STORAGE_KEY, "true");

        await act(async () => {
            root.render(<LanguageProvider><AppShell>内容</AppShell></LanguageProvider>);
        });

        const [desktop, mobile] = container.querySelectorAll("nav");
        const hrefs = (nav: HTMLElement) => [...nav.querySelectorAll("a")].map((link) => link.getAttribute("href"));
        expect(hrefs(desktop)).toEqual([...expected]);
        expect(hrefs(mobile)).toEqual([...expected]);
        expect(desktop.querySelector("a")?.textContent?.trim()).toBe(firstLabel);
        expect(mobile.querySelector("a")?.textContent?.trim()).toBe(firstLabel);
        expect(container.querySelector("header a")?.getAttribute("href")).toBe(logoHref);
    });
});
