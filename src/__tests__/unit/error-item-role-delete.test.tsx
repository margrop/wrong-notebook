// @vitest-environment jsdom
/**
 * 错题详情删除入口按角色收敛：所有者或管理员显示，可编辑成员不显示
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ErrorDetailPage from "@/app/error-items/[id]/page";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import type { ErrorItemDetail } from "@/components/error-detail/types";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    session: { status: "authenticated", data: { user: { role: "user" } } },
}));

vi.mock("next-auth/react", () => ({ useSession: () => mocks.session }));
vi.mock("next/navigation", () => ({
    useParams: () => ({ id: "e1" }),
    useRouter: () => ({ push: vi.fn() }),
    useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    confirmDialog: vi.fn(),
}));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/page-title", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/contexts/QuestionNumberingContext", () => ({ useQuestionNo: () => () => "1" }));
vi.mock("@/components/difficulty-stars", () => ({ DifficultyStars: () => null }));
vi.mock("@/components/error-detail/geogebra-section", () => ({ GeogebraSection: () => null }));
vi.mock("@/components/error-detail/image-viewer", () => ({ ImageViewer: () => null }));
vi.mock("@/components/error-detail/markdown-field-card", () => ({ MarkdownFieldCard: () => null }));
vi.mock("@/components/error-detail/notes-card", () => ({ NotesCard: () => null }));
vi.mock("@/components/error-detail/question-card", () => ({ QuestionCard: () => null }));
vi.mock("@/components/error-detail/sub-questions-card", () => ({ SubQuestionsCard: () => null }));
vi.mock("@/components/error-detail/toggle-image", () => ({ ToggleImage: () => null }));
vi.mock("@/components/error-detail/wrong-answer-card", () => ({ WrongAnswerCard: () => null }));
vi.mock("@/components/fix-latex-button", () => ({ FixLatexButton: () => null }));
vi.mock("@/components/generate-analysis-figure-button", () => ({ GenerateAnalysisFigureButton: () => null }));
vi.mock("@/components/mastery-panel", () => ({ MasteryPanel: () => null }));
vi.mock("@/components/mastery-status-badge", () => ({ MasteryStatusBadge: () => null }));
vi.mock("@/components/question-figure", () => ({ QuestionFigure: () => null }));
vi.mock("@/components/regenerate-answer-button", () => ({ RegenerateAnswerButton: () => null }));
vi.mock("@/components/short-id-badge", () => ({ ShortIdBadge: () => null }));
vi.mock("@/components/svg-animation-explainer", () => ({ SvgAnimationExplainer: () => null }));

const item: ErrorItemDetail = {
    id: "e1",
    updatedAt: "2026-12-01T00:00:00.000Z",
    role: "owner",
    canWrite: true,
    shortId: "ABC123",
    seqNo: 1,
    questionText: "题干",
    answerText: "答案",
    analysis: "解析",
    knowledgePoints: "",
    tags: [],
    masteryLevel: 0.2,
    originalImageUrl: "",
    userNotes: null,
    subjectId: "nb1",
    subject: { id: "nb1", name: "错题本" },
    difficultyStars: 1,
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

function hasDeleteButton(): boolean {
    return [...container.querySelectorAll("button")].some((button) =>
        button.textContent?.includes(translations.zh.detail.delete));
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    mocks.get.mockImplementation(async (url: string) => {
        if (url === "/api/error-items/e1") return item;
        if (url === "/api/user") return { educationStage: "junior_high" };
        return {};
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("错题删除入口按角色显示", () => {
    it("学生所有者保留删除按钮", async () => {
        mocks.session = { status: "authenticated", data: { user: { role: "user" } } };
        await act(async () => root.render(<LanguageProvider><ErrorDetailPage /></LanguageProvider>));
        await flush();

        expect(container.textContent).toContain(translations.zh.detail.title);
        expect(hasDeleteButton()).toBe(true);
    });

    it("管理员保留删除按钮", async () => {
        mocks.session = { status: "authenticated", data: { user: { role: "admin" } } };
        await act(async () => root.render(<LanguageProvider><ErrorDetailPage /></LanguageProvider>));
        await flush();

        expect(container.textContent).toContain(translations.zh.detail.title);
        expect(hasDeleteButton()).toBe(true);
    });
});
