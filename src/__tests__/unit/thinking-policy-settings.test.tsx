// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThinkingPolicySettings } from '@/components/settings/thinking-policy-settings';
import { LanguageProvider } from '@/contexts/LanguageContext';
import type { AppConfig } from '@/types/api';

let container: HTMLDivElement;
let root: Root;

const baseConfig: AppConfig = {
    aiProvider: 'gemini',
    gemini: { apiKey: 'test-key', model: 'gemini-3-flash', thinkingLevel: 'high' },
};

async function renderPolicy(config: AppConfig, onUpdate: (next: AppConfig) => void) {
    let current = config;
    const setConfig = (updater: AppConfig | ((prev: AppConfig) => AppConfig)) => {
        current = typeof updater === 'function' ? updater(current) : updater;
        onUpdate(current);
    };
    await act(async () => {
        root.render(
            <LanguageProvider>
                <ThinkingPolicySettings config={config} setConfig={setConfig as never} />
            </LanguageProvider>,
        );
    });
}

describe('ThinkingPolicySettings', () => {
    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
    });

    it('renders 4 strategy tabs and switches to balanced preset', async () => {
        let updated: AppConfig = baseConfig;
        await renderPolicy(baseConfig, (next) => { updated = next; });

        const tabs = Array.from(container.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
        expect(tabs).toHaveLength(4);
        expect(container.querySelector('[data-testid="thinking-group-recognize"]')).toBeNull();

        await act(async () => { tabs[2].click(); });
        expect(updated.thinking?.strategy).toBe('balanced');
    });

    it('shows 4 task groups and live clamped preview badges in custom mode', async () => {
        const customConfig: AppConfig = {
            ...baseConfig,
            thinking: {
                strategy: 'custom',
                taskLevels: { light: 'none', reasoning: 'high' },
            },
        };
        await renderPolicy(customConfig, () => {});

        expect(container.querySelector('[data-testid="thinking-group-recognize"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="thinking-group-light"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="thinking-group-reasoning"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="thinking-group-visual"]')).not.toBeNull();

        // Gemini 3 Flash clamps `none` -> `minimal`
        const lightRow = container.querySelector('[data-testid="thinking-group-light"]');
        expect(lightRow?.textContent).toMatch(/minimal|极低/i);
    });
});
