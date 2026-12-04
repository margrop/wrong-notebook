// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const enState = vi.hoisted(() => ({ failures: 1 }));

vi.mock('@/lib/frontend-logger', () => ({
    frontendLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/i18n/en', async (importOriginal) => {
    if (enState.failures > 0) {
        enState.failures -= 1;
        throw new Error('chunk load failed');
    }
    return await importOriginal<typeof import('@/lib/i18n/en')>();
});

import { LanguageProvider, loadEnTranslations, useLanguage } from '@/contexts/LanguageContext';
import { zh } from '@/lib/i18n/zh';
import { localStorageMock } from '../setup';

let container: HTMLDivElement;
let root: Root;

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

function Probe() {
    const { language, setLanguage, t } = useLanguage();
    return (
        <div>
            <span data-testid="language">{language}</span>
            <span data-testid="text">{t.common.loading}</span>
            <button type="button" data-testid="set-zh" onClick={() => setLanguage('zh')}>zh</button>
            <button type="button" data-testid="set-en" onClick={() => setLanguage('en')}>en</button>
        </div>
    );
}

describe('英文文案动态加载失败后可重试', () => {
    it('首次加载失败不产生未处理异常，再次切换语言可重新拉取英文文案', async () => {
        localStorageMock.setItem('app-language', 'en');

        await act(async () => root.render(<LanguageProvider><Probe /></LanguageProvider>));
        // 首次加载失败后仍显示中文回退，且 Promise 缓存已清空
        expect(enState.failures).toBe(0);
        expect(container.querySelector('[data-testid="text"]')?.textContent).toBe(zh.common.loading);

        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="set-zh"]')?.click();
        });
        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="set-en"]')?.click();
        });
        await act(async () => {
            await loadEnTranslations();
        });

        expect(container.querySelector('[data-testid="language"]')?.textContent).toBe('en');
        const { en } = await import('@/lib/i18n/en');
        expect(container.querySelector('[data-testid="text"]')?.textContent).toBe(en.common.loading);
    });
});
