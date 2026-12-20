// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSetupTokenInput } from '@/lib/setup-token-input';
import { InitializeForm } from '@/components/initialize/initialize-form';
import { LanguageProvider } from '@/contexts/LanguageContext';

vi.mock('next/navigation', () => ({
    useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('next-auth/react', () => ({
    signIn: vi.fn(),
}));

describe('parseSetupTokenInput', () => {
    it('原样提取纯令牌并去除首尾空白与引号', () => {
        expect(parseSetupTokenInput('  AbCdEf123456_xyz-99  \n')).toBe('AbCdEf123456_xyz-99');
        expect(parseSetupTokenInput('"AbCdEf123456_xyz-99"')).toBe('AbCdEf123456_xyz-99');
    });

    it('从含 localhost 或局域网 IP 的完整初始化链接中提取 token', () => {
        expect(parseSetupTokenInput('http://localhost:3000/initialize?token=Tok_123-abc')).toBe('Tok_123-abc');
        expect(parseSetupTokenInput('https://wrong.example.com/initialize?foo=1&token=Tok_123-abc&bar=2')).toBe('Tok_123-abc');
    });

    it('从相对路径或整行容器日志中提取 token', () => {
        expect(parseSetupTokenInput('/initialize?token=RelToken_99')).toBe('RelToken_99');
        expect(
            parseSetupTokenInput('{"level":40,"link":"http://localhost:3000/initialize?token=LogToken_42","msg":"尚未创建管理员"}')
        ).toBe('LogToken_42');
    });

    it('空输入返回空字符串', () => {
        expect(parseSetupTokenInput('   \n  ')).toBe('');
    });
});

describe('InitializeForm 更换令牌入口', () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        vi.stubGlobal('ResizeObserver', class {
            observe() {}
            unobserve() {}
            disconnect() {}
        });
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
        vi.clearAllMocks();
    });

    it('传入 onChangeToken 时显示更换初始化令牌按钮并触发回调', async () => {
        const onChangeToken = vi.fn();
        await act(async () => root.render(
            <LanguageProvider>
                <InitializeForm token="sample-token" onAlreadyInitialized={vi.fn()} onChangeToken={onChangeToken} />
            </LanguageProvider>,
        ));

        const changeBtn = container.querySelector('[data-testid="change-setup-token"]') as HTMLButtonElement | null;
        expect(changeBtn).not.toBeNull();
        act(() => changeBtn?.click());
        expect(onChangeToken).toHaveBeenCalledTimes(1);
    });
});
