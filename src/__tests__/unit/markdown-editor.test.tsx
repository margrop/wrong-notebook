// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MarkdownEditor } from '@/components/markdown-editor';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { translations } from '@/lib/translations';

let container: HTMLDivElement;
let root: Root;
const zh = translations.zh.markdownEditor;

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

function Harness({ initial }: { initial: string }) {
    const [value, setValue] = useState(initial);
    return <MarkdownEditor value={value} onChange={setValue} />;
}

const tab = (label: string) => [...container.querySelectorAll('button[role="tab"]')].find((b) => b.textContent === label) as HTMLButtonElement;

describe('MarkdownEditor 源代码/预览切换', () => {
    it('默认显示源代码，切换到预览后用 KaTeX 渲染公式，再切回可继续编辑', async () => {
        await act(async () => root.render(<LanguageProvider><Harness initial={'求 $\\frac{1}{2}$ 的值'} /></LanguageProvider>));

        expect(container.querySelector('textarea')?.value).toBe('求 $\\frac{1}{2}$ 的值');
        expect(tab(zh.source).getAttribute('aria-selected')).toBe('true');

        await act(async () => tab(zh.preview).click());
        expect(container.querySelector('textarea')).toBeNull();
        expect(container.querySelector('.katex')).not.toBeNull();

        await act(async () => tab(zh.source).click());
        expect(container.querySelector('textarea')?.value).toBe('求 $\\frac{1}{2}$ 的值');
    });

    it('内容为空时预览显示占位文字，双击预览回到源代码', async () => {
        await act(async () => root.render(<LanguageProvider><Harness initial="" /></LanguageProvider>));
        await act(async () => tab(zh.preview).click());

        const preview = container.querySelector('[role="tabpanel"] > div') as HTMLDivElement;
        expect(preview.textContent).toBe(zh.empty);

        await act(async () => preview.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
        expect(container.querySelector('textarea')).not.toBeNull();
    });
});

describe('公式编辑入口', () => {
    it('选择已有公式时可以取消，原文保持不变', async () => {
        const value = '求 $x$ 与 $y$';
        await act(async () => root.render(<LanguageProvider><Harness initial={value} /></LanguageProvider>));
        const edit = container.querySelector<HTMLButtonElement>('button:not([role="tab"])')!;
        expect(edit.textContent).toContain(zh.formula);
        await act(async () => edit.click());
        const dialog = document.querySelector('[role="dialog"]')!;
        expect(dialog.querySelectorAll('.katex')).toHaveLength(2);
        expect(dialog.textContent).toContain(zh.insert);
        await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(container.querySelector('textarea')?.value).toBe(value);
    });

    it('光标位于公式内部时点击顶部公式编辑仍展示选择列表、高亮当前光标处，且进入编辑后可返回列表', async () => {
        const value = '求 $x+1$ 与 $y+2$';
        await act(async () => root.render(<LanguageProvider><Harness initial={value} /></LanguageProvider>));
        const textarea = container.querySelector('textarea')!;
        // 将光标落在 $x+1$ 内部
        textarea.setSelectionRange(4, 4);

        const edit = container.querySelector<HTMLButtonElement>('button:not([role="tab"])')!;
        await act(async () => edit.click());
        const dialog = document.querySelector('[role="dialog"]')!;
        expect(dialog.querySelectorAll('.katex')).toHaveLength(2);
        expect(dialog.textContent).toContain(zh.atCursor);

        // 点击第 1 个公式进入编辑态，应出现「返回公式列表」按钮
        const formulaBtn = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.querySelector('.katex'))!;
        await act(async () => formulaBtn.click());
        const backBtn = [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === zh.backToList)!;
        expect(backBtn).toBeDefined();

        // 点击「返回公式列表」回到选择列表
        await act(async () => backBtn.click());
        expect(dialog.querySelectorAll('.katex')).toHaveLength(2);
    });

    it('内容无公式时点击公式编辑显示新建提示', async () => {
        await act(async () => root.render(<LanguageProvider><Harness initial="纯文本题目" /></LanguageProvider>));
        const edit = container.querySelector<HTMLButtonElement>('button:not([role="tab"])')!;
        await act(async () => edit.click());
        const dialog = document.querySelector('[role="dialog"]')!;
        expect(dialog.textContent).toContain(zh.emptyInsertHint);
    });

    it('只读编辑器不提供公式修改入口和符号快捷栏', async () => {
        await act(async () => root.render(<LanguageProvider><MarkdownEditor readOnly value="$x$" onChange={vi.fn()} /></LanguageProvider>));
        expect(container.textContent).not.toContain(zh.formula);
        expect(container.querySelector('[role="toolbar"]')).toBeNull();
    });
});

describe('常用数学符号快捷工具栏与实时预览', () => {
    it('点击快捷符号按钮按光标位置插入片段，支持展开更多符号', async () => {
        await act(async () => root.render(<LanguageProvider><Harness initial="已知 " /></LanguageProvider>));
        const textarea = container.querySelector('textarea')!;
        textarea.setSelectionRange(3, 3);

        const fracBtn = container.querySelector<HTMLButtonElement>(`button[aria-label="${zh.snippets.fraction}"]`)!;
        await act(async () => fracBtn.click());
        expect(container.querySelector('textarea')?.value).toBe('已知 $\\frac{}{}$');

        // 展开「更多符号」并插入 ≤
        const moreBtn = [...container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')]
            .find((b) => b.textContent?.includes(zh.moreSymbols))!;
        await act(async () => moreBtn.click());

        const leBtn = container.querySelector<HTMLButtonElement>(`button[aria-label="${zh.snippets.le}"]`)!;
        const updatedTextarea = container.querySelector('textarea')!;
        updatedTextarea.setSelectionRange(updatedTextarea.value.length, updatedTextarea.value.length);
        await act(async () => leBtn.click());
        expect(container.querySelector('textarea')?.value).toBe('已知 $\\frac{}{}$ $\\le$');
    });

    it('源码模式下提供可折叠的底部实时预览区并渲染 KaTeX', async () => {
        await act(async () => root.render(<LanguageProvider><Harness initial={'计算 $\\sqrt{9}$'} /></LanguageProvider>));

        const livePreview = container.querySelector('[data-testid="markdown-live-preview"]')!;
        expect(livePreview.querySelector('.katex')).not.toBeNull();

        const toggleBtn = livePreview.querySelector<HTMLButtonElement>('button')!;
        expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');

        await act(async () => toggleBtn.click());
        expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
        expect(livePreview.querySelector('.katex')).toBeNull();

        await act(async () => toggleBtn.click());
        expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
        expect(livePreview.querySelector('.katex')).not.toBeNull();
    });
});
