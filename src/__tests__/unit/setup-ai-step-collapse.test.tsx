// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/components/settings/provider-config-form', () => ({
    ProviderConfigForm: () => React.createElement('div', { 'data-testid': 'provider-form' }),
}));
vi.mock('@/components/settings/provider-doc-links', () => ({
    ProviderDocLinks: () => null,
}));
vi.mock('@/components/settings/ai-connection-test', () => ({
    AiConnectionTest: ({ saveButton }: { saveButton: React.ReactNode }) => React.createElement('div', null, saveButton),
}));
vi.mock('@/components/settings/channel-routing-settings', () => ({
    ChannelRoutingSettings: () => React.createElement('div', { 'data-testid': 'channel-routing-card' }),
}));

import { LanguageProvider } from '@/contexts/LanguageContext';
import { AiProviderSettings } from '@/components/settings/ai-provider-settings';

describe('AiProviderSettings routing collapse & summary', () => {
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => { root.unmount(); });
        container.remove();
    });

    it('默认折叠渠道分工并展示当前生效摘要，点击后可展开', async () => {
        await act(async () => {
            root.render(
                React.createElement(
                    LanguageProvider,
                    null,
                    React.createElement(AiProviderSettings, {
                        config: { aiProvider: 'minimax-code' },
                        setConfig: vi.fn(),
                        loading: false,
                        saving: false,
                        onSave: vi.fn(),
                    }),
                ),
            );
        });
        const toggle = container.querySelector<HTMLButtonElement>('[data-testid="toggle-channel-routing"]');
        expect(toggle).not.toBeNull();
        expect(toggle?.getAttribute('aria-expanded')).toBe('false');
        expect(container.querySelector('[data-testid="channel-routing-summary"]')?.textContent).toMatch(/全部使用主渠道|All tasks use the main channel/);
        expect(container.querySelector('[data-testid="channel-routing-card"]')).toBeNull();

        await act(async () => {
            toggle!.click();
        });
        expect(toggle?.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('[data-testid="channel-routing-card"]')).not.toBeNull();
    });

    it('配置了分工与备用渠道时在折叠摘要中展示实际路由', async () => {
        await act(async () => {
            root.render(
                React.createElement(
                    LanguageProvider,
                    null,
                    React.createElement(AiProviderSettings, {
                        config: {
                            aiProvider: 'deepseek',
                            deepseek: { apiKey: 'k1' },
                            gemini: { apiKey: 'k2' },
                            routing: { vision: 'gemini', fallback: 'minimax-code' },
                        },
                        setConfig: vi.fn(),
                        loading: false,
                        saving: false,
                        onSave: vi.fn(),
                    }),
                ),
            );
        });
        const summary = container.querySelector('[data-testid="channel-routing-summary"]')?.textContent ?? '';
        expect(summary).toContain('Google Gemini');
        expect(summary).toContain('MiniMax Code OAuth');
    });

    it('显式传入 defaultCollapseRouting={false} 时默认展开渠道分工', async () => {
        await act(async () => {
            root.render(
                React.createElement(
                    LanguageProvider,
                    null,
                    React.createElement(AiProviderSettings, {
                        config: { aiProvider: 'minimax-code' },
                        setConfig: vi.fn(),
                        loading: false,
                        saving: false,
                        onSave: vi.fn(),
                        defaultCollapseRouting: false,
                    }),
                ),
            );
        });
        expect(container.querySelector('[data-testid="channel-routing-card"]')).not.toBeNull();
    });
});
