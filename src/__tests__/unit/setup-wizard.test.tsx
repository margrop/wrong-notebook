// @vitest-environment jsdom
/**
 * SetupWizard 安装向导使用模式分流测试（#387）
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';

const mocks = vi.hoisted(() => ({
    replace: vi.fn(),
    post: vi.fn(),
    setAdminOwnNotebookEnabled: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
}));

vi.mock('next/navigation', () => ({
    useRouter: () => ({ replace: mocks.replace }),
}));
vi.mock('@/contexts/NavigationPreferencesContext', () => ({
    useNavigationPreferences: () => ({
        setAdminOwnNotebookEnabled: mocks.setAdminOwnNotebookEnabled,
    }),
}));
vi.mock('@/lib/api-client', () => ({
    apiClient: { post: mocks.post },
}));
vi.mock('@/lib/feedback', () => ({
    toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));
vi.mock('@/lib/frontend-logger', () => ({
    frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/components/setup/password-step', () => ({
    PasswordStep: ({ onDone }: { onDone: () => void }) => (
        <button type="button" data-testid="mock-password-done" onClick={onDone}>PasswordStep</button>
    ),
}));
vi.mock('@/components/setup/ai-step', () => ({
    AiStep: ({ onSaved }: { onSaved: () => void }) => (
        <button type="button" data-testid="mock-ai-done" onClick={onSaved}>AiStep</button>
    ),
}));
vi.mock('@/components/setup/notebook-step', () => ({
    NotebookStep: () => <div data-testid="mock-notebook-step">NotebookStep</div>,
}));

import { SetupWizard } from '@/components/setup/setup-wizard';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    mocks.setAdminOwnNotebookEnabled.mockResolvedValue(undefined);
    mocks.post.mockResolvedValue({ setupCompleted: true });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

describe('SetupWizard 使用模式分流', () => {
    it('选择“我自己使用”自动开启 adminOwnNotebookEnabled 并推进到 AI 步骤，完成后跳转首页', async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <SetupWizard mustChangePassword={false} setupCompleted={false} />
                </LanguageProvider>,
            );
        });

        expect(container.textContent).toContain('主要谁来使用');
        const selfBtn = container.querySelector<HTMLButtonElement>('[data-testid="setup-usage-self"]');
        expect(selfBtn).not.toBeNull();

        await act(async () => {
            selfBtn!.click();
        });

        expect(mocks.setAdminOwnNotebookEnabled).toHaveBeenCalledWith(true);
        expect(container.querySelector('[data-testid="mock-ai-done"]')).not.toBeNull();

        // 完成后续步骤
        await act(async () => {
            container.querySelector<HTMLButtonElement>('[data-testid="mock-ai-done"]')!.click();
        });
        expect(container.querySelector('[data-testid="mock-notebook-step"]')).not.toBeNull();

        const finishBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('完成'));
        expect(finishBtn).toBeDefined();
        await act(async () => {
            finishBtn!.click();
        });

        expect(mocks.post).toHaveBeenCalledWith('/api/setup', {});
        expect(mocks.replace).toHaveBeenCalledWith('/');
    });

    it('选择“帮孩子管理错题”关闭 adminOwnNotebookEnabled 并保持后续家长/管理员流程', async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <SetupWizard mustChangePassword={false} setupCompleted={false} />
                </LanguageProvider>,
            );
        });

        const familyBtn = container.querySelector<HTMLButtonElement>('[data-testid="setup-usage-family"]');
        expect(familyBtn).not.toBeNull();

        await act(async () => {
            familyBtn!.click();
        });

        expect(mocks.setAdminOwnNotebookEnabled).toHaveBeenCalledWith(false);
        expect(container.querySelector('[data-testid="mock-ai-done"]')).not.toBeNull();
    });
});
