// @vitest-environment jsdom
/**
 * 自定义 404 页面：中英文提示与返回首页/错题本入口
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotFoundPage from "@/app/not-found";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { translations } from "@/lib/translations";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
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

describe("自定义 404 页面", () => {
    it("显示中文提示并可返回首页或错题本", async () => {
        await act(async () => root.render(<LanguageProvider><NotFoundPage /></LanguageProvider>));

        expect(container.textContent).toContain("404");
        expect(container.textContent).toContain(translations.zh.notFoundPage.title);
        expect(container.textContent).toContain(translations.zh.notFoundPage.desc);
        expect(container.querySelector('a[href="/"]')?.textContent).toContain(translations.zh.notFoundPage.home);
        expect(container.querySelector('a[href="/notebooks"]')?.textContent).toContain(translations.zh.notFoundPage.notebooks);
    });
});
