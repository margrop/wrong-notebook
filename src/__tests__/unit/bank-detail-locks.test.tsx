// @vitest-environment jsdom
/**
 * 真题库详情：搜索只在回车/点击时请求，重命名与删除提交中防连点并提示失败
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BankDetail } from "@/components/banks/bank-detail";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import type { QuestionBankDetail } from "@/lib/question-bank/types";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    confirmDialog: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({ apiClient: { get: mocks.get, patch: mocks.patch, delete: mocks.delete } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
    confirmDialog: mocks.confirmDialog,
}));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn() } }));
vi.mock("@/components/banks/bank-question-card", () => ({ BankQuestionCard: () => null }));

const detail: QuestionBankDetail = {
    id: "bank-1",
    name: "E2E 题库",
    description: null,
    stage: "junior_high",
    subjectKey: "math",
    gradeRange: "[7]",
    source: null,
    sourceUrl: null,
    license: null,
    questionCount: 0,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    questions: [],
    total: 0,
    page: 1,
    pageSize: 20,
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

function findButton(label: string): HTMLButtonElement {
    const button = [...container.querySelectorAll("button")].find((candidate) =>
        candidate.textContent?.includes(label));
    expect(button).toBeTruthy();
    return button as HTMLButtonElement;
}

function setInputValue(input: HTMLInputElement, value: string) {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setValue.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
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

async function renderDetail() {
    mocks.get.mockResolvedValue(detail);
    await act(async () => root.render(
        <LanguageProvider>
            <BankDetail bankId="bank-1" notebooks={[]} onChanged={vi.fn()} onDeleted={vi.fn()} canManage />
        </LanguageProvider>,
    ));
    await flush();
}

describe("真题库详情搜索", () => {
    it("输入关键词不逐字请求，回车后才发一次请求", async () => {
        await renderDetail();
        expect(mocks.get).toHaveBeenCalledTimes(1);

        const search = container.querySelector<HTMLInputElement>('input[placeholder="搜索题干、来源或题号"]');
        expect(search).toBeTruthy();
        await act(async () => setInputValue(search!, "质数"));
        await flush();
        expect(mocks.get).toHaveBeenCalledTimes(1);

        await act(async () => search!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
        await flush();
        expect(mocks.get).toHaveBeenCalledTimes(2);
        expect(mocks.get.mock.calls[1]![0]).toContain("q=%E8%B4%A8%E6%95%B0");
    });
});

describe("真题库详情重命名", () => {
    it("表单提交中禁用并只发一次请求，失败后恢复", async () => {
        const deferred = Promise.withResolvers<void>();
        mocks.patch.mockReturnValue(deferred.promise);
        await renderDetail();

        await act(async () => findButton(translations.zh.banks.renameBank).click());
        const input = container.querySelector<HTMLInputElement>('input[placeholder="请输入新的题库名称"]');
        expect(input).toBeTruthy();
        await act(async () => setInputValue(input!, "新题库名"));

        const submit = container.querySelector<HTMLButtonElement>('form button[type="submit"]');
        expect(submit).toBeTruthy();
        await act(async () => submit!.click());
        await flush();
        expect(submit!.disabled).toBe(true);

        await act(async () => submit!.click());
        expect(mocks.patch).toHaveBeenCalledTimes(1);

        deferred.reject(new Error("network down"));
        await flush();
        expect(submit!.disabled).toBe(false);
    });
});

describe("真题库详情删除", () => {
    it("确认使用危险样式，提交中防连点，失败后恢复", async () => {
        mocks.confirmDialog.mockResolvedValue(true);
        const deferred = Promise.withResolvers<void>();
        mocks.delete.mockReturnValue(deferred.promise);
        await renderDetail();

        const deleteButton = findButton(translations.zh.banks.deleteBank);
        await act(async () => deleteButton.click());
        await flush();
        expect(mocks.confirmDialog).toHaveBeenCalledWith(translations.zh.banks.deleteBankConfirm, { destructive: true });
        expect(deleteButton.disabled).toBe(true);

        await act(async () => deleteButton.click());
        expect(mocks.delete).toHaveBeenCalledTimes(1);

        deferred.reject(new Error("network down"));
        await flush();
        expect(deleteButton.disabled).toBe(false);
    });
});
