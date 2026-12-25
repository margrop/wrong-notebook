// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    prepareMarkdownMath: vi.fn((content?: string | null) => content ?? ''),
    renderToString: vi.fn((tex: string) => `<span class="katex">${tex}</span>`),
}));

vi.mock('@/lib/markdown-math', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/markdown-math')>();
    return {
        ...actual,
        prepareMarkdownMath: mocks.prepareMarkdownMath,
    };
});

vi.mock('katex', () => ({
    default: {
        renderToString: mocks.renderToString,
    },
}));

import { MarkdownRenderer } from '@/components/markdown-renderer';
import { QuestionSummary } from '@/components/error-list/question-summary';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('MarkdownRenderer & QuestionSummary memoization', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('does not recompute Markdown or KaTeX when parent updates unrelated state', async () => {
        function Parent() {
            const [tick, setTick] = useState(0);
            return (
                <div>
                    <button id="tick-btn" onClick={() => setTick((t) => t + 1)}>
                        {tick}
                    </button>
                    <MarkdownRenderer content="Hello $x^2$" />
                    <QuestionSummary text="Solve $a + b = c$" maxLength={80} />
                </div>
            );
        }

        const container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);

        await act(async () => {
            root.render(<Parent />);
        });

        expect(mocks.prepareMarkdownMath).toHaveBeenCalledTimes(1);
        expect(mocks.renderToString).toHaveBeenCalledTimes(1);

        const btn = container.querySelector('#tick-btn') as HTMLButtonElement;
        await act(async () => {
            btn.click();
            btn.click();
            btn.click();
        });

        expect(btn.textContent).toBe('3');
        expect(mocks.prepareMarkdownMath).toHaveBeenCalledTimes(1);
        expect(mocks.renderToString).toHaveBeenCalledTimes(1);

        await act(async () => {
            root.unmount();
        });
        container.remove();
    });
});
