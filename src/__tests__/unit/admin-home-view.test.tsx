// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    sessionStatus: "authenticated" as "loading" | "authenticated" | "unauthenticated",
    sessionRole: "admin" as "user" | "admin",
    adminOwnNotebookEnabled: false as boolean | undefined,
    viewingAs: null as { id: string; name: string; email: string } | null,
    switchViewingAs: vi.fn(),
    navigateAfterViewAsChange: vi.fn(),
    setAdminOwnNotebookEnabled: vi.fn().mockResolvedValue(undefined),
    apiGet: vi.fn().mockResolvedValue([]),
    apiPost: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next-auth/react", () => ({
    useSession: () => ({
        status: mocks.sessionStatus,
        data: mocks.sessionStatus === "authenticated"
            ? { user: { id: "u1", name: "Admin", email: "admin@example.test", role: mocks.sessionRole } }
            : null,
    }),
}));
vi.mock("@/contexts/AdminViewAsContext", () => ({
    useAdminViewAs: () => ({
        viewingAs: mocks.viewingAs,
        switchViewingAs: mocks.switchViewingAs,
    }),
}));
vi.mock("@/lib/admin-view-as", () => ({
    navigateAfterViewAsChange: mocks.navigateAfterViewAsChange,
}));
vi.mock("@/contexts/NavigationPreferencesContext", () => ({
    useNavigationPreferences: () => ({
        fourth: "exams",
        loaded: true,
        setFourth: vi.fn(),
        adminOwnNotebookEnabled: mocks.adminOwnNotebookEnabled,
        setAdminOwnNotebookEnabled: mocks.setAdminOwnNotebookEnabled,
    }),
}));
vi.mock("@/lib/api-client", () => ({
    apiClient: { get: mocks.apiGet, post: mocks.apiPost, patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/frontend-logger", () => ({
    frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/hooks/use-mobile-viewport", () => ({
    useMobileViewport: () => false,
}));
vi.mock("@/lib/hooks/use-question-import", () => ({
    MAX_QUESTION_PARTS: 4,
    useQuestionImport: () => ({
        confirmBeforeImport: false,
        step: "upload",
        analysisStep: "idle",
        completedStages: [],
        saveError: null,
        dismissSaveError: vi.fn(),
        showPendingTaskCard: false,
        pendingTask: null,
        refreshPendingTask: vi.fn(),
        dismissPendingTask: vi.fn(),
        lastImported: null,
        dismissImported: vi.fn(),
        batchImages: null,
        closeBatch: vi.fn(),
        parts: [],
        isBusy: false,
        finishParts: vi.fn(),
        discardParts: vi.fn(),
        selectImage: vi.fn(),
        selectImages: vi.fn(),
        submitText: vi.fn(),
        createTextBatch: vi.fn(),
        creatingBatch: false,
        croppingImage: null,
        isCropperOpen: false,
        closeCropper: vi.fn(),
        cropRegions: vi.fn(),
        autoSplitImage: vi.fn(),
        addPart: vi.fn(),
        parsedData: null,
        saveReviewed: vi.fn(),
        cancelReview: vi.fn(),
        currentImage: null,
        aiTimeout: 60000,
        setAnalysisStep: vi.fn(),
        saveQuestion: vi.fn(),
    }),
}));
vi.mock("@/components/upload-zone", () => ({
    UploadZone: () => <div data-testid="upload-zone" />,
}));
vi.mock("@/components/notebook-selector", () => ({
    NotebookSelector: () => <div data-testid="notebook-selector" />,
}));
vi.mock("@/components/batch-import-panel", () => ({
    BatchImportPanel: () => null,
}));
vi.mock("@/components/correction-editor", () => ({
    CorrectionEditor: () => null,
}));
vi.mock("@/components/direct-text-editor", () => ({
    DirectTextEditor: () => null,
}));
vi.mock("@/components/file-import/file-import-panel", () => ({
    FileImportPanel: () => null,
}));
vi.mock("@/components/image-cropper", () => ({
    ImageCropper: () => null,
}));
vi.mock("@/components/import-result-banner", () => ({
    ImportResultBanner: () => null,
}));
vi.mock("@/components/import-tasks/pending-import-task", () => ({
    PendingImportTask: () => null,
}));
vi.mock("@/components/question-parts-bar", () => ({
    QuestionPartsBar: () => null,
}));
vi.mock("@/components/question-save-error", () => ({
    QuestionSaveError: () => null,
}));
vi.mock("@/components/text-input-zone", () => ({
    TextInputZone: () => null,
}));

import Home from "@/app/page";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";

let container: HTMLDivElement;
let root: Root;

function setInputValue(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.sessionStatus = "authenticated";
    mocks.sessionRole = "admin";
    mocks.adminOwnNotebookEnabled = false;
    mocks.viewingAs = null;
    mocks.switchViewingAs.mockReset().mockImplementation(async (id: string, fallback?: { id: string; name: string | null; email: string }) =>
        fallback ?? { id, name: "大宝", email: "kid@example.test" },
    );
    mocks.navigateAfterViewAsChange.mockReset();
    mocks.setAdminOwnNotebookEnabled.mockClear();
    mocks.apiGet.mockReset().mockResolvedValue([]);
    mocks.apiPost.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => {
        root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
});

async function renderHome() {
    await act(async () => {
        root.render(
            <LanguageProvider>
                <Home />
            </LanguageProvider>,
        );
    });
}

describe("管理员关闭本人错题开关后的精简首页", () => {
    it("管理员本人视角且开关关闭时展示精简首页与创建孩子引导，不渲染录题区和错题统计，也不请求个人错题接口", async () => {
        await renderHome();

        expect(container.textContent).toContain(translations.zh.home.adminHeroSubtitle);
        expect(container.textContent).toContain(translations.zh.home.adminOpenDashboard);
        expect(container.textContent).toContain(translations.zh.home.adminOpenBanks);
        expect(container.textContent).toContain(translations.zh.home.adminCreateChild);
        expect(container.querySelector('[data-testid="admin-home-child-guide"]')).not.toBeNull();
        expect(container.textContent).toContain(translations.zh.home.adminChildGuideTitle);
        expect(container.textContent).not.toContain(translations.zh.home.heroSubtitle);
        expect(container.textContent).not.toContain(translations.zh.home.dueCount);
        expect(container.querySelector('[data-testid="upload-zone"]')).toBeNull();
        expect(container.querySelector('[data-testid="home-target-notebook"]')).toBeNull();
        const getUrls = mocks.apiGet.mock.calls.map((call) => call[0]);
        expect(getUrls).not.toContain("/api/notebooks");
        expect(getUrls).not.toContain("/api/review/due?countOnly=true");
    });

    it("在精简首页点击创建孩子账号并提交后，展示创建成功引导并支持一键切换到孩子视角", async () => {
        const created = {
            id: "kid-1",
            name: "大宝",
            email: "kid1@example.test",
            role: "user",
            isActive: true,
            createdAt: "2026-12-13T00:00:00.000Z",
        };
        mocks.apiPost.mockResolvedValueOnce(created);
        mocks.apiGet
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ id: created.id, name: created.name, email: created.email }]);

        await renderHome();

        const guideCreateBtn = container.querySelector('[data-testid="admin-home-guide-create-btn"]') as HTMLButtonElement | null;
        expect(guideCreateBtn).not.toBeNull();
        await act(async () => {
            guideCreateBtn!.click();
        });

        const nameInput = document.getElementById("create-user-name") as HTMLInputElement | null;
        const emailInput = document.getElementById("create-user-email") as HTMLInputElement | null;
        const passwordInput = document.getElementById("create-user-password") as HTMLInputElement | null;
        expect(nameInput).not.toBeNull();
        expect(emailInput).not.toBeNull();
        expect(passwordInput).not.toBeNull();

        await act(async () => {
            setInputValue(nameInput!, "大宝");
            setInputValue(emailInput!, "kid1@example.test");
            setInputValue(passwordInput!, "secret123");
        });

        const submitButton = [...document.querySelectorAll("button")].find((button) =>
            button.textContent?.includes(translations.zh.admin.createUserSubmit),
        );
        expect(submitButton).toBeDefined();

        await act(async () => {
            submitButton!.click();
        });

        expect(mocks.apiPost).toHaveBeenCalledWith("/api/admin/users", {
            email: "kid1@example.test",
            name: "大宝",
            password: "secret123",
        });

        const banner = container.querySelector('[data-testid="admin-home-created-banner"]');
        expect(banner).not.toBeNull();
        expect(banner?.textContent).toContain("大宝");
        expect(banner?.textContent).toContain("kid1@example.test");

        const switchBtn = container.querySelector('[data-testid="admin-home-switch-created"]') as HTMLButtonElement | null;
        expect(switchBtn).not.toBeNull();
        await act(async () => {
            switchBtn!.click();
        });

        expect(mocks.switchViewingAs).toHaveBeenCalledWith("kid-1", {
            id: "kid-1",
            name: "大宝",
            email: "kid1@example.test",
        });
        expect(mocks.navigateAfterViewAsChange).toHaveBeenCalledWith("/");
    });

    it("已有孩子账号时展示快捷切换卡片而非空状态引导，点击孩子可直接切换视角", async () => {
        mocks.apiGet.mockResolvedValueOnce([
            { id: "stu-1", name: "小明", email: "xiaoming@example.test" },
        ]);

        await renderHome();

        expect(container.querySelector('[data-testid="admin-home-child-guide"]')).toBeNull();
        const quickSwitch = container.querySelector('[data-testid="admin-home-child-quick-switch"]');
        expect(quickSwitch).not.toBeNull();
        expect(quickSwitch?.textContent).toContain("小明");

        const childButton = [...quickSwitch!.querySelectorAll("button")].find((button) =>
            button.textContent?.includes("小明"),
        );
        expect(childButton).toBeDefined();

        await act(async () => {
            childButton!.click();
        });

        expect(mocks.switchViewingAs).toHaveBeenCalledWith("stu-1", {
            id: "stu-1",
            name: "小明",
            email: "xiaoming@example.test",
        });
        expect(mocks.navigateAfterViewAsChange).toHaveBeenCalledWith("/");
    });

    it("在精简首页点击启用按钮后调用 setAdminOwnNotebookEnabled(true)", async () => {
        await renderHome();

        const enableButton = [...container.querySelectorAll("button")].find((button) =>
            button.textContent?.includes(translations.zh.home.adminEnableOwnAction),
        );
        expect(enableButton).toBeDefined();

        await act(async () => {
            enableButton!.click();
        });
        expect(mocks.setAdminOwnNotebookEnabled).toHaveBeenCalledWith(true);
    });

    it("开启开关或切换到学生账号时恢复完整录题首页", async () => {
        mocks.adminOwnNotebookEnabled = true;
        await renderHome();

        expect(container.textContent).toContain(translations.zh.home.heroSubtitle);
        expect(container.querySelector('[data-testid="upload-zone"]')).not.toBeNull();

        mocks.adminOwnNotebookEnabled = false;
        mocks.viewingAs = { id: "stu-1", name: "学生", email: "student@example.test" };
        await renderHome();

        expect(container.textContent).toContain(translations.zh.home.heroSubtitle);
        expect(container.querySelector("h1")?.textContent).toContain("学生");
        expect(container.querySelector("h1")?.textContent).not.toContain("Admin");
        expect(container.querySelector('[data-testid="upload-zone"]')).not.toBeNull();
    });

    it("会话加载中先展示加载态，避免管理员首帧闪现录题区并在偏好返回后卸载重建", async () => {
        mocks.sessionStatus = "loading";
        mocks.adminOwnNotebookEnabled = undefined;
        await renderHome();

        expect(container.querySelector('[data-testid="upload-zone"]')).toBeNull();
        expect(container.textContent).not.toContain(translations.zh.home.heroSubtitle);
        expect(mocks.apiGet).not.toHaveBeenCalled();
    });
});
