// @vitest-environment jsdom
/**
 * MarkdownFieldCard：只读成员隐藏编辑按钮与标题栏写操作，同时保留折叠切换
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownFieldCard } from "@/components/error-detail/markdown-field-card";
import { LanguageProvider } from "@/contexts/LanguageContext";

vi.mock("@/components/markdown-renderer", () => ({
    MarkdownRenderer: ({ content }: { content?: string | null }) => <div data-testid="markdown-content">{content}</div>,
}));

vi.mock("@/components/markdown-editor", () => ({
    MarkdownEditor: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} />
    ),
}));

let container: HTMLDivElement;
let root: Root;

async function renderCard(props: { readOnly?: boolean; collapsible?: boolean; defaultCollapsed?: boolean }) {
    await act(async () => {
        root.render(
            <LanguageProvider>
                <MarkdownFieldCard
                    title="参考答案"
                    value="x = 3"
                    onSave={vi.fn()}
                    logLabel="answer"
                    rows={4}
                    headerActions={<button type="button">重新生成完整解答</button>}
                    {...props}
                />
            </LanguageProvider>,
        );
    });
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

describe("MarkdownFieldCard 只读与折叠行为", () => {
    it("只读时隐藏 headerActions 与编辑按钮，保留折叠切换按钮", async () => {
        await renderCard({ readOnly: true, collapsible: true, defaultCollapsed: true });

        expect(container.textContent).not.toContain("重新生成完整解答");
        expect(container.querySelector('button[title*="参考答案"]')).toBeNull();
        expect(container.querySelector('[data-testid="markdown-content"]')).toBeNull();

        const toggle = [...container.querySelectorAll("button")].find((btn) =>
            btn.textContent?.includes("展开") || btn.textContent?.includes("Expand"));
        expect(toggle).toBeDefined();

        await act(async () => {
            toggle?.click();
        });
        expect(container.querySelector('[data-testid="markdown-content"]')?.textContent).toBe("x = 3");
    });

    it("可编辑时显示 headerActions 与编辑按钮", async () => {
        await renderCard({ readOnly: false, collapsible: true, defaultCollapsed: false });

        expect(container.textContent).toContain("重新生成完整解答");
        expect(container.querySelector('button[title*="参考答案"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="markdown-content"]')?.textContent).toBe("x = 3");
    });
});
