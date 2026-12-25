// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { zh } from '@/lib/i18n/zh';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/contexts/LanguageContext', () => ({
    useLanguage: () => ({ t: zh, language: 'zh', setLanguage: vi.fn() }),
}));
vi.mock('@/contexts/AdminViewAsContext', () => ({
    useAdminViewAs: () => ({ viewingAs: null }),
}));
vi.mock('@/contexts/QuestionNumberingContext', () => ({
    useQuestionNumbering: () => ({ numbering: 'short_id' }),
}));
vi.mock('@/contexts/TimeZoneContext', () => ({
    useTimeZone: () => ({ timeZone: 'Asia/Shanghai' }),
}));
vi.mock('@/contexts/ThemeContext', () => ({
    useTheme: () => ({ preference: 'system', setPreference: vi.fn() }),
}));
vi.mock('@/components/settings/admin-own-notebook-setting', () => ({ AdminOwnNotebookSetting: () => <div data-testid="admin-own-notebook" /> }));
vi.mock('@/components/settings/duplicate-threshold-setting', () => ({ DuplicateThresholdSetting: () => <div data-testid="duplicate-threshold" /> }));
vi.mock('@/components/settings/geogebra-preference-setting', () => ({ GeogebraPreferenceSetting: () => <div data-testid="geogebra-setting" /> }));
vi.mock('@/components/settings/import-preference-setting', () => ({ ImportPreferenceSetting: () => <div data-testid="import-pref" /> }));
vi.mock('@/components/settings/mastery-threshold-setting', () => ({ MasteryThresholdSetting: () => <div data-testid="mastery-threshold" /> }));
vi.mock('@/components/settings/question-grade-setting', () => ({ QuestionGradeSetting: () => <div data-testid="question-grade" /> }));
vi.mock('@/components/settings/svg-animation-preference-setting', () => ({ SvgAnimationPreferenceSetting: () => <div data-testid="svg-animation" /> }));
vi.mock('@/components/settings/question-numbering-setting', () => ({ QuestionNumberingSetting: () => <div data-testid="question-numbering" /> }));
vi.mock('@/components/settings/figure-review-setting', () => ({ FigureReviewSetting: () => <div data-testid="figure-review" /> }));

import { GeneralSettings } from '@/components/settings/general-settings';
import { TimeZoneSetting } from '@/components/settings/time-zone-setting';
import type { AppConfig } from '@/types/api';

describe('GeneralSettings & TimeZoneSetting (#250)', () => {
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;

    beforeEach(() => {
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

    it('shows common preferences by default and collapses advanced settings until expanded', async () => {
        const config = { timeZone: 'Asia/Shanghai', timeouts: { analyze: 180000 } } as unknown as AppConfig;
        await act(async () => {
            root.render(<GeneralSettings config={config} setConfig={vi.fn()} isAdmin={true} disabled={false} />);
        });

        expect(container.textContent).toContain(zh.settings.general.commonPreferencesTitle);
        expect(container.querySelector('[data-testid="svg-animation"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="duplicate-threshold"]')).toBeNull();
        expect(container.querySelector('[data-testid="geogebra-setting"]')).toBeNull();

        const toggleBtn = Array.from(container.querySelectorAll('button')).find((b) =>
            b.textContent?.includes(zh.settings.general.advancedSettingsTitle),
        );
        expect(toggleBtn).toBeTruthy();

        await act(async () => {
            toggleBtn!.click();
        });

        expect(container.querySelector('[data-testid="duplicate-threshold"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="geogebra-setting"]')).not.toBeNull();
        expect(container.textContent).toContain(zh.settings.general.timeZoneLabel);
    });

    it('renders custom IANA input when existing time zone is not in presets', async () => {
        const onChange = vi.fn();
        await act(async () => {
            root.render(<TimeZoneSetting value="Europe/Berlin" onChange={onChange} disabled={false} />);
        });

        const input = container.querySelector('#app-time-zone') as HTMLInputElement | null;
        expect(input).not.toBeNull();
        expect(input!.value).toBe('Europe/Berlin');
    });

    it('shows theme selector in common preferences and hides admin-only global fields for non-admins (#386)', async () => {
        const config = { timeZone: 'Asia/Shanghai', timeouts: { analyze: 180000 } } as unknown as AppConfig;
        await act(async () => {
            root.render(<GeneralSettings config={config} setConfig={vi.fn()} isAdmin={false} disabled={false} />);
        });

        expect(container.querySelector('[data-testid="general-theme-select"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="question-numbering"]')).toBeNull();
        expect(container.querySelector('#collapse-answers-for-students')).toBeNull();
        expect(container.querySelector('#student-focus-mode')).toBeNull();
    });
});
