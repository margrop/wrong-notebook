// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserAccountCapabilities } from "@/lib/ai/account";

const mocks = vi.hoisted(() => ({
    capabilities: {} as UserAccountCapabilities,
    get: vi.fn(async () => ({ aiProvider: "minimax" })),
    session: {
        status: "authenticated" as const,
        data: { user: { id: "admin-1", email: "admin@example.com", role: "admin" } },
    },
}));

vi.mock("next-auth/react", () => ({
    useSession: () => mocks.session,
}));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/contexts/LanguageContext", () => ({
    useLanguage: () => ({
        language: "zh",
        t: {
            settings: {
                title: "设置",
                desc: "管理偏好与数据",
                save: "保存",
                tabs: {
                    general: "通用",
                    account: "账户",
                    data: "数据",
                    ai: "AI 设置",
                    prompts: "提示词",
                    admin: "用户管理",
                    danger: "危险操作",
                    about: "关于",
                },
            },
            admin: { dashboard: { title: "管理后台" } },
            setup: { rerun: "重新初始化" },
        },
    }),
}));
vi.mock("@/contexts/TimeZoneContext", () => ({
    useTimeZone: () => ({ setTimeZone: vi.fn() }),
}));
vi.mock("@/contexts/QuestionNumberingContext", () => ({
    useQuestionNumbering: () => ({ setNumbering: vi.fn() }),
}));
vi.mock("@/lib/api-client", () => ({
    apiClient: {
        get: vi.fn(async (url: string) => {
            if (url === "/api/account/capabilities") {
                return mocks.capabilities;
            }
            return mocks.get();
        }),
        post: vi.fn(),
    },
}));
vi.mock("@/lib/frontend-logger", () => ({
    frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/telemetry/client", () => ({
    trackEvent: vi.fn(),
}));
// 简化子组件，避免无关网络请求
vi.mock("@/components/admin/user-management", () => ({ UserManagement: () => <div data-testid="user-mgmt" /> }));
vi.mock("@/components/settings/about-settings", () => ({ AboutSettings: () => <div /> }));
vi.mock("@/components/settings/account-logout-setting", () => ({ AccountLogoutSetting: () => <div /> }));
vi.mock("@/components/settings/account-settings", () => ({ AccountSettings: () => <div /> }));
vi.mock("@/components/settings/ai-provider-settings", () => ({ AiProviderSettings: () => <div data-testid="ai-provider-settings" /> }));
vi.mock("@/components/settings/cnm-tag-import-settings", () => ({ CnmTagImportSettings: () => <div /> }));
vi.mock("@/components/settings/danger-zone-settings", () => ({ DangerZoneSettings: () => <div data-testid="danger-zone" /> }));
vi.mock("@/components/settings/delete-account-settings", () => ({ DeleteAccountSettings: () => <div data-testid="delete-account-settings" /> }));
vi.mock("@/components/settings/ai-consent-setting", () => ({ AiConsentSetting: () => <div /> }));
vi.mock("@/components/settings/data-backup-settings", () => ({ DataBackupSettings: () => <div /> }));
vi.mock("@/components/settings/debug-log-settings", () => ({ DebugLogSettings: () => <div /> }));
vi.mock("@/components/settings/general-settings", () => ({ GeneralSettings: () => <div /> }));
vi.mock("@/components/settings/paper-group-settings", () => ({ PaperGroupSettings: () => <div /> }));
vi.mock("@/components/settings/question-type-settings", () => ({ QuestionTypeSettings: () => <div /> }));
vi.mock("@/components/settings/prompt-settings", () => ({ PromptSettings: () => <div /> }));
vi.mock("@/components/settings/telemetry/telemetry-settings", () => ({ TelemetrySettings: () => <div /> }));
vi.mock("@/components/settings/tts-settings", () => ({ TtsSettings: () => <div /> }));

import { SettingsDialog } from "@/components/settings-dialog";
import { resetAccountCapabilitiesCacheForTest } from "@/lib/hooks/use-account-capabilities";

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

describe("SettingsDialog 账号能力可见性控制", () => {
    beforeEach(() => {
        resetAccountCapabilitiesCacheForTest();
        mocks.capabilities = {};
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => {
            root.unmount();
        });
        container.remove();
        resetAccountCapabilitiesCacheForTest();
    });

    async function openDialogAndSwitchToDanger() {
        await act(async () => {
            root.render(<SettingsDialog />);
        });
        await flush();

        const trigger = container.querySelector("button");
        expect(trigger).not.toBeNull();
        await act(async () => {
            trigger!.click();
        });
        await flush();

        const dangerTab = Array.from(document.body.querySelectorAll('[role="tab"]')).find(
            (el) => el.textContent?.includes("危险操作")
        ) as HTMLElement | undefined;
        expect(dangerTab).toBeDefined();
        await act(async () => {
            dangerTab!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
            dangerTab!.click();
        });
        await flush();
    }

    it("默认 capabilities 为 {} 时，AI 设置标签页与注销账号入口均正常显示", async () => {
        await openDialogAndSwitchToDanger();

        const aiTab = Array.from(document.body.querySelectorAll('[role="tab"]')).find(
            (el) => el.textContent?.includes("AI 设置")
        );
        expect(aiTab).toBeDefined();
        expect(document.body.querySelector('[data-testid="delete-account-settings"]')).not.toBeNull();
    });

    it("当 hideAiSettings 与 hideSelfDelete 为 true 时，对应设置入口被隐藏", async () => {
        mocks.capabilities = { hideAiSettings: true, hideSelfDelete: true };
        await openDialogAndSwitchToDanger();

        const aiTab = Array.from(document.body.querySelectorAll('[role="tab"]')).find(
            (el) => el.textContent?.includes("AI 设置")
        );
        expect(aiTab).toBeUndefined();
        expect(document.body.querySelector('[data-testid="delete-account-settings"]')).toBeNull();
        expect(document.body.querySelector('[data-testid="danger-zone"]')).not.toBeNull();
    });
});
