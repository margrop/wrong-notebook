// @vitest-environment jsdom
/**
 * 题库批量编辑：只提交勾选字段，未勾选字段不出现在请求体；成功后回传更新题数。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BankBatchEditDialog } from "@/components/banks/bank-batch-edit-dialog";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";

const mocks = vi.hoisted(() => ({ patch: vi.fn() }));

vi.mock("@/lib/api-client", () => ({ apiClient: { patch: mocks.patch } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/lib/frontend-logger", () => ({ frontendLogger: { error: vi.fn() } }));

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 0);
        await promise;
    });
}

function setSelectValue(select: HTMLSelectElement, value: string) {
    const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
    setValue.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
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

describe("题库题目批量编辑", () => {
    it("只提交勾选的年级字段，成功后回传更新题数", async () => {
        const onSaved = vi.fn();
        mocks.patch.mockResolvedValue({ updated: 2 });
        await act(async () => root.render(
            <LanguageProvider>
                <BankBatchEditDialog
                    bankId="bank-1"
                    stage="primary"
                    ids={["q1", "q2"]}
                    onClose={vi.fn()}
                    onSaved={onSaved}
                />
            </LanguageProvider>,
        ));
        await flush();

        const checkboxes = document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        expect(checkboxes.length).toBe(7);
        await act(async () => checkboxes[0]!.click());

        const gradeSelect = document.querySelectorAll<HTMLSelectElement>("select")[0]!;
        await act(async () => setSelectValue(gradeSelect, "3"));

        const apply = [...document.querySelectorAll("button")].find((button) =>
            button.textContent?.includes(translations.zh.banks.batchEditDialog.apply));
        expect(apply).toBeTruthy();
        await act(async () => apply!.click());
        await flush();

        expect(mocks.patch).toHaveBeenCalledWith(
            "/api/question-banks/bank-1/questions",
            { ids: ["q1", "q2"], grade: 3 },
        );
        expect(onSaved).toHaveBeenCalledWith(2);
    });
});
