// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubQuestionsCard } from '@/components/error-detail/sub-questions-card';
import { LanguageProvider } from '@/contexts/LanguageContext';
import type { ErrorItemDetail } from '@/components/error-detail/types';

vi.mock('@/components/markdown-renderer', () => ({
    MarkdownRenderer: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));
vi.mock('@/lib/feedback', () => ({ toast: { error: vi.fn() } }));

let container: HTMLDivElement;
let root: Root;

function findButton(text: string): HTMLButtonElement | undefined {
    return [...document.querySelectorAll('button')].find((button) => button.textContent?.includes(text));
}

function itemWith(subQuestions: string | null): ErrorItemDetail {
    return {
        id: 'e1',
        questionText: '整题题干',
        answerText: '整题答案',
        analysis: '解析',
        knowledgePoints: '[]',
        tags: [],
        masteryLevel: 0,
        originalImageUrl: '',
        userNotes: null,
        subQuestions,
    };
}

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

async function render(item: ErrorItemDetail, saveFields: (fields: Partial<ErrorItemDetail>) => Promise<void>) {
    await act(async () => root.render(
        <LanguageProvider><SubQuestionsCard item={item} saveFields={saveFields} /></LanguageProvider>,
    ));
}

describe('小问分区卡片', () => {
    it('展示各小问题干与答案，单问题目不渲染', async () => {
        await render(itemWith(JSON.stringify([
            { index: 1, stem: '求 x', answer: 'x=1' },
            { index: 2, stem: '求 y', answer: '' },
        ])), vi.fn());
        expect(document.body.textContent).toContain('第 1 小问');
        expect(document.body.textContent).toContain('求 x');
        expect(document.body.textContent).toContain('x=1');
        expect(document.body.textContent).toContain('第 2 小问');

        await act(async () => root.render(
            <LanguageProvider><SubQuestionsCard item={itemWith(null)} saveFields={vi.fn()} /></LanguageProvider>,
        ));
        expect(document.body.textContent).not.toContain('小问');
    });

    it('展示逐问知识点，编辑边界时保留标签', async () => {
        const saveFields = vi.fn(async () => undefined);
        await render(itemWith(JSON.stringify([
            { index: 1, stem: '作轴对称图形', answer: '图略', tags: ['轴对称'], auxTags: ['坐标系'] },
            { index: 2, stem: '求 PA+PB 最小', answer: 'P 点' },
        ])), saveFields);
        expect(document.body.textContent).toContain('小问知识点');
        expect(document.body.textContent).toContain('轴对称');
        expect(document.body.textContent).toContain('坐标系');

        await act(async () => findButton('编辑')!.click());
        const textareas = [...document.querySelectorAll('textarea')];
        await act(async () => {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
            setter.call(textareas[0], '作轴对称图形（含作图）');
            textareas[0].dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => findButton('保存')!.click());
        expect(saveFields).toHaveBeenCalledWith({
            subQuestions: JSON.stringify([
                { index: 1, stem: '作轴对称图形（含作图）', answer: '图略', tags: ['轴对称'], auxTags: ['坐标系'] },
                { index: 2, stem: '求 PA+PB 最小', answer: 'P 点' },
            ]),
        });
    });

    it('编辑后保存小问边界与内容', async () => {
        const saveFields = vi.fn(async () => undefined);
        await render(itemWith(JSON.stringify([
            { index: 1, stem: '求 x', answer: 'x=1' },
            { index: 2, stem: '求 y', answer: 'y=2' },
        ])), saveFields);

        await act(async () => findButton('编辑')!.click());
        expect(document.body.textContent).toContain('编辑小问边界与内容');

        const textareas = [...document.querySelectorAll('textarea')];
        expect(textareas).toHaveLength(4);
        await act(async () => {
            // 绕过 React 的 value 追踪，按原生 setter 赋值后再触发 input
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
            setter.call(textareas[0], '求 x 与 y');
            textareas[0].dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => findButton('保存')!.click());

        expect(saveFields).toHaveBeenCalledWith({
            subQuestions: JSON.stringify([
                { index: 1, stem: '求 x 与 y', answer: 'x=1' },
                { index: 2, stem: '求 y', answer: 'y=2' },
            ]),
        });
        expect(document.body.textContent).not.toContain('编辑小问边界与内容');
    });
});
