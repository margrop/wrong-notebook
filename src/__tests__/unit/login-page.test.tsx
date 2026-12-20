// @vitest-environment jsdom
/**
 * 登录页交互：密码明文切换与输入法属性，以及 Cookie 未保存时给出明确提示而不是死循环跳转。
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';

const mocks = vi.hoisted(() => ({
    signIn: vi.fn(),
    getSession: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
}));

vi.mock('next-auth/react', () => ({
    signIn: mocks.signIn,
    getSession: mocks.getSession,
}));
vi.mock('next/navigation', () => ({
    useRouter: () => ({ push: mocks.push, replace: mocks.replace, refresh: mocks.refresh }),
}));
vi.mock('next/image', () => ({
    default: (props: Record<string, unknown>) => <img alt="" {...props} />,
}));
vi.mock('@/lib/frontend-logger', () => ({
    frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/lib/page-title', () => ({ usePageTitle: vi.fn() }));

import LoginPage from '@/app/login/page';

let container: HTMLDivElement;
let root: Root;

function setInputValue(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        json: async () => ({ allowRegistration: false, initialized: true }),
    }));
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

const renderLogin = () => act(async () => {
    root.render(<LanguageProvider><LoginPage /></LanguageProvider>);
});

describe('LoginPage', () => {
    it('密码框支持明文切换，邮箱和密码框关闭自动大写与拼写检查', async () => {
        await renderLogin();

        const emailInput = container.querySelector<HTMLInputElement>('input#email');
        const passwordInput = container.querySelector<HTMLInputElement>('input#password');
        expect(emailInput).not.toBeNull();
        expect(passwordInput).not.toBeNull();

        expect(emailInput?.getAttribute('autocapitalize')).toBe('none');
        expect(emailInput?.getAttribute('autocorrect')).toBe('off');
        expect(emailInput?.getAttribute('spellcheck')).toBe('false');

        expect(passwordInput?.type).toBe('password');
        expect(passwordInput?.getAttribute('autocapitalize')).toBe('none');
        expect(passwordInput?.getAttribute('autocorrect')).toBe('off');
        expect(passwordInput?.getAttribute('spellcheck')).toBe('false');

        const toggleButton = passwordInput?.parentElement?.querySelector<HTMLButtonElement>('button[type="button"]');
        expect(toggleButton).not.toBeNull();
        expect(toggleButton?.getAttribute('aria-label')).toBe('显示');
        await act(async () => {
            toggleButton?.click();
        });
        expect(passwordInput?.type).toBe('text');
        expect(toggleButton?.getAttribute('aria-label')).toBe('隐藏');
    });

    it('signIn 无报错但 getSession 为空时提示 Cookie 未保存，不触发跳转死循环', async () => {
        mocks.signIn.mockResolvedValue({ ok: true, error: undefined });
        mocks.getSession.mockResolvedValue(null);

        await renderLogin();

        const emailInput = container.querySelector<HTMLInputElement>('input#email')!;
        const passwordInput = container.querySelector<HTMLInputElement>('input#password')!;
        const form = container.querySelector('form')!;

        await act(async () => {
            setInputValue(emailInput, 'kid@example.com');
            setInputValue(passwordInput, 'P@ss!#123');
        });
        await act(async () => {
            form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });

        expect(mocks.signIn).toHaveBeenCalledWith('credentials', {
            redirect: false,
            email: 'kid@example.com',
            password: 'P@ss!#123',
        });
        expect(mocks.push).not.toHaveBeenCalled();
        expect(container.textContent).toContain('Cookie');
    });

    it('signIn 返回 ok: false 且无 error 字符串时显示登录失败提示', async () => {
        mocks.signIn.mockResolvedValue({ ok: false, error: null });

        await renderLogin();

        const emailInput = container.querySelector<HTMLInputElement>('input#email')!;
        const passwordInput = container.querySelector<HTMLInputElement>('input#password')!;
        const form = container.querySelector('form')!;

        await act(async () => {
            setInputValue(emailInput, 'kid@example.com');
            setInputValue(passwordInput, 'wrong-pass');
        });
        await act(async () => {
            form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });

        expect(mocks.getSession).not.toHaveBeenCalled();
        expect(mocks.push).not.toHaveBeenCalled();
        expect(container.textContent).toContain('登录失败');
    });
});
