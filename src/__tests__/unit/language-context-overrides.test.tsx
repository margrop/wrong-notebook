// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/i18n/overrides', () => ({
    TRANSLATION_OVERRIDES: {
        zh: { app: { title: '自定义中文标题' } },
        en: { app: { title: 'Custom EN Title' } },
    },
}));

import { LanguageProvider, useLanguage } from '@/contexts/LanguageContext';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe() {
    const { language, setLanguage, t } = useLanguage();
    return (
        <div>
            <span data-testid="lang">{language}</span>
            <span data-testid="title">{t.app.title}</span>
            <button data-testid="to-en" onClick={() => setLanguage('en')}>to-en</button>
            <button data-testid="to-zh" onClick={() => setLanguage('zh')}>to-zh</button>
        </div>
    );
}

describe('LanguageContext TRANSLATION_OVERRIDES & memoization', () => {
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;

    beforeEach(() => {
        localStorage.clear();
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

    it('在 zh 和 en 模式下均正确合并 TRANSLATION_OVERRIDES', async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <Probe />
                </LanguageProvider>,
            );
        });

        expect(container.querySelector('[data-testid="title"]')?.textContent).toBe('自定义中文标题');

        await act(async () => {
            (container.querySelector('[data-testid="to-en"]') as HTMLButtonElement).click();
        });
        // 等待动态 import('@/lib/i18n/en') 完成
        await act(async () => {
            await new Promise((r) => setTimeout(r, 50));
        });

        expect(container.querySelector('[data-testid="lang"]')?.textContent).toBe('en');
        expect(container.querySelector('[data-testid="title"]')?.textContent).toBe('Custom EN Title');
    });
});
