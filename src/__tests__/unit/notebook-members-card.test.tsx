// @vitest-environment jsdom
/**
 * 共享成员弹窗：退出共享提交中禁用按钮，失败提示错误
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotebookMembersDialog } from "@/components/notebook-members-dialog";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";
import type { Notebook } from "@/types/api";

const mocks = vi.hoisted(() => ({
    delete: vi.fn(),
    confirmDialog: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({ apiClient: { post: vi.fn(), patch: vi.fn(), delete: mocks.delete } }));
vi.mock("@/lib/feedback", () => ({
    toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
    confirmDialog: mocks.confirmDialog,
}));

const sharedNotebook: Notebook = {
    id: "nb1",
    name: "共享错题本",
    userId: "u-owner",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    role: "read",
    ownerName: "Owner",
    shareId: "share-1",
    _count: { errorItems: 0 },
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

describe("共享成员弹窗退出共享", () => {
    it("提交中禁用按钮，连点只发一次请求，失败后恢复", async () => {
        mocks.confirmDialog.mockResolvedValue(true);
        const deferred = Promise.withResolvers<void>();
        mocks.delete.mockReturnValue(deferred.promise);

        await act(async () => root.render(
            <LanguageProvider>
                <NotebookMembersDialog
                    notebook={sharedNotebook}
                    open
                    onOpenChange={vi.fn()}
                    onChanged={vi.fn().mockResolvedValue(undefined)}
                    onLeft={vi.fn()}
                />
            </LanguageProvider>,
        ));

        const leaveButton = [...document.querySelectorAll("button")].find((button) =>
            button.textContent?.includes(translations.zh.notebooks.sharing.leave));
        expect(leaveButton).toBeTruthy();

        await act(async () => leaveButton!.click());
        await flush();
        expect(leaveButton!.disabled).toBe(true);

        await act(async () => leaveButton!.click());
        expect(mocks.delete).toHaveBeenCalledTimes(1);

        deferred.reject(new Error("network down"));
        await flush();
        expect(leaveButton!.disabled).toBe(false);
    });
});
