// @vitest-environment jsdom
/**
 * 编辑控件的保存/取消按钮：提交中禁用，避免连点触发并发请求或关闭弹窗
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaveCancelButtons } from "@/components/error-detail/edit-controls";
import { LanguageProvider } from "@/contexts/LanguageContext";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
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

describe("SaveCancelButtons 提交中禁用", () => {
    it("disabled 时保存与取消均不可点击", async () => {
        const onSave = vi.fn();
        const onCancel = vi.fn();
        await act(async () => root.render(
            <LanguageProvider>
                <SaveCancelButtons onSave={onSave} onCancel={onCancel} disabled />
            </LanguageProvider>,
        ));

        const buttons = [...container.querySelectorAll("button")];
        expect(buttons).toHaveLength(2);
        expect(buttons.every((button) => button.disabled)).toBe(true);

        await act(async () => buttons.forEach((button) => button.click()));
        expect(onSave).not.toHaveBeenCalled();
        expect(onCancel).not.toHaveBeenCalled();
    });

    it("未禁用时保存与取消均可触发", async () => {
        const onSave = vi.fn();
        const onCancel = vi.fn();
        await act(async () => root.render(
            <LanguageProvider>
                <SaveCancelButtons onSave={onSave} onCancel={onCancel} />
            </LanguageProvider>,
        ));

        const buttons = [...container.querySelectorAll("button")];
        await act(async () => buttons[0]!.click());
        await act(async () => buttons[1]!.click());
        expect(onSave).toHaveBeenCalledTimes(1);
        expect(onCancel).toHaveBeenCalledTimes(1);
    });
});
