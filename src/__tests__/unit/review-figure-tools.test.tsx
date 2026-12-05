// @vitest-environment jsdom
/**
 * ReviewFigureTools：校对页去掉配图时同时清除 SVG 与裁剪原配图，避免残留大图阻止保存。
 */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/components/regenerate-figure-button', () => ({
    RegenerateFigureButton: () => null,
}));

import { ReviewFigureTools } from '@/components/import-tasks/review-figure-tools';
import { LanguageProvider } from '@/contexts/LanguageContext';

let container: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
});

afterEach(() => {
    if (root) {
        act(() => {
            root?.unmount();
        });
        root = null;
    }
    container.remove();
});

describe('ReviewFigureTools', () => {
    it('点击去掉配图时同时清空 figureSvg 与 figureImage', async () => {
        const onChange = vi.fn();
        root = createRoot(container);
        await act(async () => {
            root!.render(createElement(
                LanguageProvider,
                null,
                createElement(ReviewFigureTools, {
                    endpoint: '/api/import-tasks/t1/figure',
                    target: 'import-task:t1:figure',
                    reload: vi.fn(),
                    hasFigure: true,
                    onChange,
                }),
            ));
        });

        const button = container.querySelector('button');
        expect(button).not.toBeNull();
        await act(async () => {
            button!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        });

        expect(onChange).toHaveBeenCalledWith({
            hasFigure: false,
            figureSvg: null,
            figureImage: null,
        });
    });
});
