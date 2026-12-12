// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { zh } from '@/lib/i18n/zh';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const confirmDialogMock = vi.fn();

vi.mock('@/contexts/LanguageContext', () => ({
    useLanguage: () => ({ t: zh, language: 'zh', setLanguage: vi.fn() }),
}));
vi.mock('@/lib/feedback', () => ({
    confirmDialog: (...args: unknown[]) => confirmDialogMock(...args),
    toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/components/markdown-renderer', () => ({
    MarkdownRenderer: ({ content }: { content: string }) => <div data-testid="md-content">{content}</div>,
}));
vi.mock('@/components/markdown-editor', () => ({
    MarkdownEditor: () => <textarea />,
}));

import { MarkdownFieldCard } from '@/components/error-detail/markdown-field-card';

describe('MarkdownFieldCard student focus mode (#260)', () => {
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;

    beforeEach(() => {
        confirmDialogMock.mockReset();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => {
            root.unmount();
        });
        container.remove();
    });

    it('hides edit and header actions in readOnly mode and asks confirmation before expanding', async () => {
        confirmDialogMock.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

        await act(async () => {
            root.render(
                <MarkdownFieldCard
                    title="参考答案"
                    value="答案是 42"
                    onSave={vi.fn()}
                    logLabel="answer"
                    rows={4}
                    readOnly={true}
                    collapsible={true}
                    defaultCollapsed={true}
                    confirmBeforeExpand="确定已完成独立思考并查看答案与解析吗？"
                    headerActions={<button data-testid="ai-regen">重新生成</button>}
                />,
            );
        });

        // readOnly hides edit button & headerActions
        expect(container.querySelector('[data-testid="ai-regen"]')).toBeNull();
        expect(container.querySelector('[data-testid="md-content"]')).toBeNull();

        // First click: user cancels confirmation -> stays collapsed
        const expandBtn = container.querySelector('button');
        expect(expandBtn).not.toBeNull();
        await act(async () => {
            expandBtn!.click();
        });
        expect(confirmDialogMock).toHaveBeenCalledTimes(1);
        expect(container.querySelector('[data-testid="md-content"]')).toBeNull();

        // Second click: user confirms -> expands content
        await act(async () => {
            expandBtn!.click();
        });
        expect(confirmDialogMock).toHaveBeenCalledTimes(2);
        expect(container.querySelector('[data-testid="md-content"]')?.textContent).toBe('答案是 42');
    });
});
