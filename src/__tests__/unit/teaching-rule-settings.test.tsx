// @vitest-environment jsdom
/**
 * 题型讲解规则编辑器：默认展示第一条规则，中文文本框修改回调规则 id 与语言。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TeachingRuleSettings } from "@/components/settings/teaching-rule-settings";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { AppConfig } from "@/types/api";

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 0);
        await promise;
    });
}

function setTextAreaValue(textarea: HTMLTextAreaElement, value: string) {
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setValue.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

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

describe("题型讲解规则编辑器", () => {
    it("修改中文规则时回传规则 id、语言与文本", async () => {
        const onUpdate = vi.fn();
        const config: AppConfig = { aiProvider: "minimax", prompts: {} };
        await act(async () => root.render(
            <LanguageProvider>
                <TeachingRuleSettings config={config} onUpdate={onUpdate} />
            </LanguageProvider>,
        ));
        await flush();

        const textareas = container.querySelectorAll<HTMLTextAreaElement>("textarea");
        expect(textareas.length).toBe(2);
        await act(async () => setTextAreaValue(textareas[0]!, "先列条件再推导"));
        await flush();

        expect(onUpdate).toHaveBeenCalledWith("math.calculation.v1", "zh", "先列条件再推导");
    });
});
