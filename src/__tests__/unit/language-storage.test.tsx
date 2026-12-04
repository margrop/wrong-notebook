// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/frontend-logger', () => ({
    frontendLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { LanguageProvider, useLanguage } from '@/contexts/LanguageContext';
import { zh } from '@/lib/i18n/zh';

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
            <button type="button" data-testid="set-en" onClick={() => setLanguage('en')}>en</button>
            <button type="button" data-testid="set-zh" onClick={() => setLanguage('zh')}>zh</button>
        </div>
    );
}

function renderProvider() {
    return act(async () => root.render(<LanguageProvider><Probe /></LanguageProvider>));
}

function readLanguage() {
    return container.querySelector('[data-testid="language"]')?.textContent;
}

describe('LanguageProvider 在存储不可用时仍可渲染与切换', () => {
    it('localStorage.getItem 抛 SecurityError 时按默认语言渲染，不崩溃', async () => {
        vi.stubGlobal('localStorage', {
            getItem: vi.fn(() => { throw new DOMException('denied', 'SecurityError'); }),
            setItem: vi.fn(() => undefined),
        });

        await renderProvider();

        expect(readLanguage()).toBe('zh');
        expect(container.querySelector('[data-testid="text"]')?.textContent).toBe(zh.common.loading);
    });

    it('localStorage.setItem 抛 QuotaExceededError 时当前会话内仍可切换到英文', async () => {
        vi.stubGlobal('localStorage', {
            getItem: vi.fn(() => null),
            setItem: vi.fn(() => { throw new DOMException('quota exceeded', 'QuotaExceededError'); }),
        });

        await renderProvider();
        expect(readLanguage()).toBe('zh');

        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="set-en"]')?.click();
        });

        expect(readLanguage()).toBe('en');
    });

    it('存储写入失败后可再切回中文，内存回退跟随最新选择', async () => {
        vi.stubGlobal('localStorage', {
            getItem: vi.fn(() => null),
            setItem: vi.fn(() => { throw new DOMException('denied', 'SecurityError'); }),
        });

        await renderProvider();
        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="set-en"]')?.click();
        });
        expect(readLanguage()).toBe('en');

        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="set-zh"]')?.click();
        });
        expect(readLanguage()).toBe('zh');
    });
});
