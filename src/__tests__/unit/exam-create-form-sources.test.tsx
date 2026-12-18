// @vitest-environment jsdom
/**
 * 组卷表单中「来源」多选条件：
 * - 加载所选错题本的可用来源与未设置题数
 * - 支持多选来源与「未设置」，并在提交时写入 POST /api/exams 的 itemSources
 * - 来源较多时提供搜索框并保留已选来源可见
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExamCreateForm } from "@/components/exam/exam-create-form";
import { ItemSourcesSection } from "@/components/exam/exam-create-form/item-sources-section";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { NO_ITEM_SOURCE } from "@/lib/exam/exam-types";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    post: vi.fn(),
    push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/lib/api-client", () => ({
    apiClient: {
        get: (...args: unknown[]) => mocks.get(...args),
        post: (...args: unknown[]) => mocks.post(...args),
    },
}));
vi.mock("@/lib/hooks/use-paper-groups", () => ({
    usePaperGroups: () => ({ groups: [], loading: false }),
}));
vi.mock("@/lib/hooks/use-question-types", () => ({
    useQuestionTypes: () => ({ types: [] }),
}));
vi.mock("@/components/tag-input", () => ({
    TagInput: () => <div data-testid="tag-input" />,
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("ResizeObserver", class {
        observe() {}
        unobserve() {}
        disconnect() {}
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    mocks.get.mockReset();
    mocks.post.mockReset();
    mocks.push.mockReset();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe("组卷表单来源多选", () => {
    it("加载所选错题本的可用来源，多选并提交 itemSources", async () => {
        mocks.get.mockImplementation(async (url: string) => {
            if (url === "/api/notebooks") {
                return [{ id: "sub-1", name: "数学", _count: { errorItems: 4 } }];
            }
            if (url.startsWith("/api/exams/sources")) {
                return {
                    items: [
                        { source: "期中试卷", count: 2 },
                        { source: "期末复习", count: 1 },
                    ],
                    unsetCount: 1,
                };
            }
            return {};
        });
        mocks.post.mockResolvedValue({ id: "paper-1", title: "数学", requestedCount: 10, questionCount: 3 });

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ExamCreateForm />
                </LanguageProvider>
            );
        });
        await flush();

        expect(mocks.get).toHaveBeenCalledWith("/api/exams/sources?subjectIds=sub-1&source=error-items");

        const buttons = Array.from(container.querySelectorAll("button"));
        const midtermBtn = buttons.find((b) => b.textContent?.includes("期中试卷") && b.textContent?.includes("(2)"));
        const notSetBtn = buttons.find((b) => b.textContent?.includes("未设置") && b.textContent?.includes("(1)"));
        expect(midtermBtn).toBeTruthy();
        expect(notSetBtn).toBeTruthy();

        await act(async () => {
            midtermBtn!.click();
            notSetBtn!.click();
        });

        const form = container.querySelector("form")!;
        await act(async () => {
            form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        });
        await flush();

        expect(mocks.post).toHaveBeenCalledWith(
            "/api/exams",
            expect.objectContaining({
                subjectIds: ["sub-1"],
                itemSources: ["期中试卷", NO_ITEM_SOURCE],
            })
        );
        expect(mocks.push).toHaveBeenCalledWith("/exams/paper-1");
    });

    it("来源数量超过 8 个时展示搜索框，筛选时仍保留已选项", async () => {
        const availableSources = Array.from({ length: 10 }, (_, idx) => ({
            source: `模拟卷${idx + 1}`,
            count: 10 - idx,
        }));
        const onToggle = vi.fn();
        const onClear = vi.fn();

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ItemSourcesSection
                        hasSelectedNotebooks
                        availableSources={availableSources}
                        unsetCount={0}
                        selectedSources={["模拟卷1"]}
                        loading={false}
                        onToggle={onToggle}
                        onClear={onClear}
                    />
                </LanguageProvider>
            );
        });

        const searchInput = container.querySelector('input[placeholder="搜索来源…"]') as HTMLInputElement | null;
        expect(searchInput).toBeTruthy();

        const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
        await act(async () => {
            setInput.call(searchInput, "模拟卷9");
            searchInput!.dispatchEvent(new Event("input", { bubbles: true }));
        });

        const text = container.textContent ?? "";
        expect(text).toContain("模拟卷1");
        expect(text).toContain("模拟卷9");
        expect(text).not.toContain("模拟卷2");

        const clearBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "清空");
        expect(clearBtn).toBeTruthy();
        await act(async () => {
            clearBtn!.click();
        });
        expect(onClear).toHaveBeenCalledTimes(1);
    });

    it("切换到真题库时默认跟随账户年级，支持多选年级或清空为不限", async () => {
        mocks.get.mockImplementation(async (url: string) => {
            if (url === "/api/notebooks") {
                return [{ id: "sub-1", name: "初中数学", stage: "junior_high", _count: { errorItems: 4 } }];
            }
            if (url === "/api/user") {
                return { educationStage: "junior_high", fixedGradeSemester: "初一上", gradeRecognitionMode: "fixed" };
            }
            if (url.startsWith("/api/exams/sources")) {
                return { items: [{ source: "2024海淀期中", count: 3 }], unsetCount: 0 };
            }
            return {};
        });
        mocks.post.mockResolvedValue({ id: "paper-bank-1", title: "初中数学", requestedCount: 10, questionCount: 3 });

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ExamCreateForm />
                </LanguageProvider>
            );
        });
        await flush();

        const bankBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "真题库");
        expect(bankBtn).toBeTruthy();
        await act(async () => {
            bankBtn!.click();
        });
        await flush();

        expect(mocks.get).toHaveBeenCalledWith("/api/user");
        expect(mocks.get).toHaveBeenCalledWith("/api/exams/sources?subjectIds=sub-1&source=question-bank&grades=7");

        const gradeContainer = container.querySelector('[data-testid="exam-bank-grades"]');
        expect(gradeContainer).toBeTruthy();
        const gradeButtons = Array.from(gradeContainer!.querySelectorAll("button"));
        expect(gradeButtons.map((b) => b.textContent)).toEqual(["不限", "初一", "初二", "初三"]);

        // 再多选初二并提交，校验 grades: [7, 8]
        const grade8Btn = gradeButtons.find((b) => b.textContent === "初二")!;
        await act(async () => {
            grade8Btn.click();
        });
        await flush();

        const form = container.querySelector("form")!;
        await act(async () => {
            form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        });
        await flush();

        expect(mocks.post).toHaveBeenCalledWith(
            "/api/exams",
            expect.objectContaining({
                subjectIds: ["sub-1"],
                source: "question-bank",
                grades: [7, 8],
            })
        );
    });
});
