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
    setAdminOwnNotebookEnabled: vi.fn().mockResolvedValue(undefined),
    apiGet: vi.fn().mockResolvedValue([]),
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
    useAdminViewAs: () => ({ viewingAs: mocks.viewingAs }),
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
    apiClient: { get: mocks.apiGet, post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock("@/lib/frontend-logger", () => ({
    frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/hooks/use-mobile-viewport", () => ({
    useMobileViewport: () => false,
}));
vi.mock("@/lib/hooks/use-question-import", () => ({
    MAX_QUESTION_PARTS: 4,
    useQuestionImport: () => ({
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

beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.sessionStatus = "authenticated";
    mocks.sessionRole = "admin";
    mocks.adminOwnNotebookEnabled = false;
    mocks.viewingAs = null;
    mocks.setAdminOwnNotebookEnabled.mockClear();
    mocks.apiGet.mockClear();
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
    it("管理员本人视角且开关关闭时展示精简首页，不渲染录题区和错题统计，也不请求个人错题接口", async () => {
        await renderHome();

        expect(container.textContent).toContain(translations.zh.home.adminHeroSubtitle);
        expect(container.textContent).toContain(translations.zh.home.adminOpenDashboard);
        expect(container.textContent).toContain(translations.zh.home.adminOpenBanks);
        expect(container.textContent).not.toContain(translations.zh.home.heroSubtitle);
        expect(container.textContent).not.toContain(translations.zh.home.dueCount);
        expect(container.querySelector('[data-testid="upload-zone"]')).toBeNull();
        expect(container.querySelector('[data-testid="home-target-notebook"]')).toBeNull();
        expect(mocks.apiGet).not.toHaveBeenCalled();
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
