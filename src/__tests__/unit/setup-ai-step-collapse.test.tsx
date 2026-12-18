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

describe('AiProviderSettings defaultCollapseRouting (#249)', () => {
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

    it('设置页默认展开渠道分工', async () => {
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
        expect(container.querySelector('[data-testid="channel-routing-card"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="toggle-channel-routing"]')).toBeNull();
    });

    it('传入 defaultCollapseRouting 时默认折叠，点击后可展开', async () => {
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
                        defaultCollapseRouting: true,
                    }),
                ),
            );
        });
        const toggle = container.querySelector<HTMLButtonElement>('[data-testid="toggle-channel-routing"]');
        expect(toggle).not.toBeNull();
        expect(toggle?.getAttribute('aria-expanded')).toBe('false');
        expect(container.querySelector('[data-testid="channel-routing-card"]')).toBeNull();

        await act(async () => {
            toggle!.click();
        });
        expect(toggle?.getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('[data-testid="channel-routing-card"]')).not.toBeNull();
    });
});
