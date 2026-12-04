import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    signOut: vi.fn(),
    shareCurrentPage: vi.fn().mockResolvedValue("clipboard"),
    apiGet: vi.fn().mockResolvedValue({ aiProvider: "minimax" }),
}));

vi.mock("next/navigation", () => ({
    usePathname: () => "/",
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next-auth/react", () => ({
    signOut: mocks.signOut,
    useSession: () => ({
        status: "authenticated",
        data: { user: { id: "u1", name: "Tester", email: "tester@example.test", role: "user" } },
    }),
}));
vi.mock("@/lib/share-page", () => ({ shareCurrentPage: mocks.shareCurrentPage }));
vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.apiGet, post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }, confirmDialog: vi.fn() }));
vi.mock("@/lib/hooks/use-eula-gate", () => ({ useEulaGate: () => ({ pending: false, status: null, accept: vi.fn() }) }));
vi.mock("@/lib/hooks/use-page-telemetry", () => ({ usePageTelemetry: vi.fn() }));
vi.mock("@/lib/hooks/use-setup-redirect", () => ({ useSetupRedirect: vi.fn() }));
vi.mock("@/lib/hooks/use-import-tasks", () => ({ useImportTaskList: () => ({ data: null }) }));
vi.mock("@/contexts/MobileNavContext", () => ({ useMobileNav: () => ({ fourth: "exams" }) }));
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

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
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
    });

    it("打开设置并切换到账户标签页后可点击退出登录", async () => {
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
        expect(mocks.signOut).toHaveBeenCalledWith({ callbackUrl: "/login" });
    });

    it("AccountLogoutSetting 点击退出按钮触发 signOut", async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <AccountLogoutSetting />
                </LanguageProvider>,
            );
        });

        const button = container.querySelector("button")!;
        await act(async () => button.click());
        expect(mocks.signOut).toHaveBeenCalledWith({ callbackUrl: "/login" });
    });
});
