// @vitest-environment jsdom
/**
 * 真题库列表加载失败：显示错误提示与重试入口，重试成功后恢复题库列表
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BanksPage from "@/app/banks/page";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import type { QuestionBankSummary } from "@/lib/question-bank/types";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("next-auth/react", () => ({
    useSession: () => ({ status: "authenticated", data: { user: { role: "user" } } }),
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get } }));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn() } }));
vi.mock("@/lib/page-title", () => ({ usePageTitle: vi.fn() }));

const bank: QuestionBankSummary = {
    id: "bank-1",
    name: "E2E 题库",
    description: null,
    stage: "junior_high",
    subjectKey: "math",
    gradeRange: "[7]",
    source: null,
    sourceUrl: null,
    license: null,
    questionCount: 2,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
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

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("真题库列表加载失败", () => {
    it("失败时显示错误与重试，重试成功后恢复题库列表且不显示空态", async () => {
        let bankCalls = 0;
        mocks.get.mockImplementation(async (url: string) => {
            if (url === "/api/question-banks") {
                bankCalls += 1;
                if (bankCalls === 1) throw new Error("network down");
                return { banks: [bank] };
            }
            if (url === "/api/notebooks") return [];
            return [];
        });

        await act(async () => root.render(<LanguageProvider><BanksPage /></LanguageProvider>));
        await flush();

        expect(container.textContent).toContain(translations.zh.banks.loadErrorTitle);
        expect(container.textContent).not.toContain(translations.zh.banks.empty);

        const retry = [...container.querySelectorAll("button")].find((button) =>
            button.textContent?.includes(translations.zh.banks.loadErrorRetry));
        expect(retry).toBeTruthy();
        await act(async () => retry!.click());
        await flush();

        expect(container.textContent).not.toContain(translations.zh.banks.loadErrorTitle);
        expect(container.textContent).toContain(bank.name);
    });
});
