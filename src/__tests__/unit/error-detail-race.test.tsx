// @vitest-environment jsdom
/**
 * 错题详情连续切题：旧请求晚到或失败时不能覆盖当前题目、版本号，也不能误跳列表。
 */
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ErrorDetailPage from "@/app/error-items/[id]/page";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { ErrorItemDetail } from "@/components/error-detail/types";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    put: vi.fn(),
    currentId: "e1",
    push: vi.fn(),
    replace: vi.fn(),
    session: { status: "authenticated", data: { user: { role: "user" } } },
}));

vi.mock("next-auth/react", () => ({ useSession: () => mocks.session }));
vi.mock("next/navigation", () => ({
    useParams: () => ({ id: mocks.currentId }),
    useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
    useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, put: mocks.put, delete: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
    confirmDialog: vi.fn(),
}));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/page-title", () => ({ usePageTitle: vi.fn() }));
vi.mock("@/contexts/QuestionNumberingContext", () => ({ useQuestionNo: () => () => "1" }));
vi.mock("@/components/difficulty-stars", () => ({ DifficultyStars: () => null }));
vi.mock("@/components/error-detail/geogebra-section", () => ({ GeogebraSection: () => null }));
vi.mock("@/components/error-detail/image-viewer", () => ({ ImageViewer: () => null }));
vi.mock("@/components/error-detail/markdown-field-card", () => ({
    MarkdownFieldCard: ({ headerActions }: { headerActions?: ReactNode }) => <div>{headerActions}</div>,
}));
vi.mock("@/components/error-detail/notes-card", () => ({ NotesCard: () => null }));
vi.mock("@/components/error-detail/sub-questions-card", () => ({ SubQuestionsCard: () => null }));
vi.mock("@/components/error-detail/toggle-image", () => ({ ToggleImage: () => null }));
vi.mock("@/components/error-detail/wrong-answer-card", () => ({ WrongAnswerCard: () => null }));
vi.mock("@/components/fix-latex-button", () => ({ FixLatexButton: () => null }));
vi.mock("@/components/generate-analysis-figure-button", () => ({ GenerateAnalysisFigureButton: () => null }));
vi.mock("@/components/mastery-panel", () => ({ MasteryPanel: () => null }));
vi.mock("@/components/mastery-status-badge", () => ({ MasteryStatusBadge: () => null }));
vi.mock("@/components/question-figure", () => ({ QuestionFigure: () => null }));
vi.mock("@/components/regenerate-answer-button", () => ({
    RegenerateAnswerButton: ({ errorItemId }: { errorItemId: string }) => (
        <span data-testid="reanswer-button">{errorItemId}</span>
    ),
}));
vi.mock("@/components/short-id-badge", () => ({ ShortIdBadge: () => null }));
vi.mock("@/components/svg-animation-explainer", () => ({ SvgAnimationExplainer: () => null }));
vi.mock("@/components/review-queue-nav", () => ({ ReviewQueueNav: () => null }));
vi.mock("@/components/error-detail/question-card", () => ({
    QuestionCard: ({ item, saveFields }: { item: ErrorItemDetail; saveFields: (fields: Partial<ErrorItemDetail>) => Promise<void> }) => (
        <div>
            <span data-testid="question-card-id">{item.id}</span>
            <button type="button" data-testid="save" onClick={() => { void saveFields({ questionText: "edited" }); }}>save</button>
        </div>
    ),
}));

interface Deferred<T> {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
    const { promise, resolve, reject } = Promise.withResolvers<T>();
    return { promise, resolve, reject };
}

function makeItem(id: string): ErrorItemDetail {
    return {
        id,
        updatedAt: `2026-12-01T00:00:0${id.slice(-1)}.000Z`,
        role: "owner",
        canWrite: true,
        shortId: `S${id}`,
        seqNo: Number(id.slice(-1)),
        questionText: `题干 ${id}`,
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
}

const pendingItems = new Map<string, Deferred<ErrorItemDetail>>();

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 0);
        await promise;
    });
}

async function renderPage() {
    await act(async () => root.render(<LanguageProvider><ErrorDetailPage /></LanguageProvider>));
    await flush();
}

function renderedItemId(): string | null {
    return container.querySelector('[data-testid="question-card-id"]')?.textContent ?? null;
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    pendingItems.clear();
    mocks.currentId = "e1";
    mocks.session = { status: "authenticated", data: { user: { role: "user" } } };
    mocks.get.mockImplementation((url: string) => {
        if (url === "/api/user") return Promise.resolve({ educationStage: "junior_high" });
        if (url === "/api/settings") return Promise.resolve({});
        if (url.startsWith("/api/error-items/")) {
            const id = url.slice("/api/error-items/".length);
            const pending = deferred<ErrorItemDetail>();
            pendingItems.set(id, pending);
            return pending.promise;
        }
        return Promise.resolve({});
    });
    mocks.put.mockImplementation(async (url: string) => {
        const id = url.slice("/api/error-items/".length);
        return { updatedAt: makeItem(id).updatedAt };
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

describe("错题详情连续切题竞态", () => {
    it("旧题晚到响应不覆盖当前题目", async () => {
        await renderPage();
        pendingItems.get("e1")!.resolve(makeItem("e1"));
        await flush();
        expect(renderedItemId()).toBe("e1");

        mocks.currentId = "e2";
        await renderPage();
        mocks.currentId = "e3";
        await renderPage();

        pendingItems.get("e3")!.resolve(makeItem("e3"));
        await flush();
        expect(renderedItemId()).toBe("e3");

        // 旧题 e2 的响应晚于当前 e3 返回
        pendingItems.get("e2")!.resolve(makeItem("e2"));
        await flush();
        expect(renderedItemId()).toBe("e3");
    });

    it("答案与解析卡片都提供重新生成按钮", async () => {
        mocks.session = { status: "authenticated", data: { user: { role: "admin" } } };
        await renderPage();
        pendingItems.get("e1")!.resolve(makeItem("e1"));
        await flush();

        const buttons = Array.from(container.querySelectorAll('[data-testid="reanswer-button"]'));
        expect(buttons).toHaveLength(2);
        expect(buttons.map((button) => button.textContent)).toEqual(["e1", "e1"]);
    });

    it("旧题晚到错误不把用户从当前题目踢回列表", async () => {
        await renderPage();
        pendingItems.get("e1")!.resolve(makeItem("e1"));
        await flush();

        mocks.currentId = "e2";
        await renderPage();
        mocks.currentId = "e3";
        await renderPage();

        pendingItems.get("e3")!.resolve(makeItem("e3"));
        await flush();

        pendingItems.get("e2")!.reject(new Error("old request failed"));
        await flush();
        expect(mocks.push).not.toHaveBeenCalledWith("/notebooks");
        expect(renderedItemId()).toBe("e3");
    });

    it("旧题响应不覆盖当前题的保存版本号", async () => {
        await renderPage();
        pendingItems.get("e1")!.resolve(makeItem("e1"));
        await flush();

        mocks.currentId = "e2";
        await renderPage();
        mocks.currentId = "e3";
        await renderPage();

        pendingItems.get("e3")!.resolve(makeItem("e3"));
        await flush();

        pendingItems.get("e2")!.resolve(makeItem("e2"));
        await flush();

        const saveButton = container.querySelector(`[data-testid="save"]`);
        await act(async () => saveButton!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
        await flush();

        expect(mocks.put).toHaveBeenCalledWith(
            "/api/error-items/e3",
            expect.objectContaining({ expectedUpdatedAt: makeItem("e3").updatedAt }),
        );
    });
});
