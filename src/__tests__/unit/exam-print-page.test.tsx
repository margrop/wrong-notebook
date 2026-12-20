// @vitest-environment jsdom
/**
 * 试卷打印页加载失败状态：不再永久停在「加载中」，展示错误提示与返回试卷入口
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ExamPrintPage from "@/app/exams/[id]/print/page";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, patch: vi.fn() } }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "paper-1" }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ui/back-button", () => ({
    BackButton: ({ fallbackUrl }: { fallbackUrl: string }) => <a href={fallbackUrl}>返回试卷</a>,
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

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe("试卷打印页加载失败", () => {
    it("展示错误提示与返回试卷入口，不再显示加载中", async () => {
        mocks.get.mockRejectedValue(new Error("404"));
        await act(async () => root.render(<LanguageProvider><ExamPrintPage /></LanguageProvider>));
        await flush();

        expect(container.textContent).toContain(translations.zh.exam.printLoadFailed);
        expect(container.textContent).toContain(translations.zh.exam.printLoadFailedHint);
        expect(container.textContent).not.toContain(translations.zh.common.loading);
        expect(container.querySelector('a[href="/exams/paper-1"]')).toBeTruthy();
    });
});
