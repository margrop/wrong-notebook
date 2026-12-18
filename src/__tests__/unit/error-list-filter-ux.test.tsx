// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { filterQuestionTypesForSubject, QUESTION_TYPES } from '@/lib/question/question-type';

vi.mock('@/components/knowledge-filter', () => ({
    KnowledgeFilter: () => React.createElement('div', { 'data-testid': 'knowledge-filter' }),
}));
vi.mock('@/components/error-list/paper-level-filter', () => ({
    PaperLevelFilter: () => React.createElement('div', { 'data-testid': 'paper-level-filter' }),
}));
vi.mock('@/lib/hooks/use-question-types', () => ({
    useQuestionTypes: () => ({ types: [] }),
}));

import { LanguageProvider } from '@/contexts/LanguageContext';
import {
    DESKTOP_FILTERS_COLLAPSED_STORAGE_KEY,
    ErrorListFiltersPanel,
} from '@/components/error-list/error-list-filters-panel';

describe('error list filter UX (#242)', () => {
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;

    beforeEach(() => {
        window.localStorage.clear();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => { root.unmount(); });
        container.remove();
    });

    it('数学等理科默认隐藏阅读理解/完形填空/写作，但保留已选中的题型；语文/英语正常展示', () => {
        const mathTypes = filterQuestionTypesForSubject(QUESTION_TYPES, '数学');
        expect(mathTypes).not.toContain('reading');
        expect(mathTypes).not.toContain('cloze');
        expect(mathTypes).not.toContain('writing');
        expect(mathTypes).toContain('calculation');

        const mathWithSelected = filterQuestionTypesForSubject(QUESTION_TYPES, 'Math', ['reading']);
        expect(mathWithSelected).toContain('reading');
        expect(mathWithSelected).not.toContain('cloze');

        const englishTypes = filterQuestionTypesForSubject(QUESTION_TYPES, '英语');
        expect(englishTypes).toContain('reading');
        expect(englishTypes).toContain('cloze');
        expect(englishTypes).toContain('writing');
    });

    it('ErrorListFiltersPanel 支持折叠持久化并展示已生效筛选数量徽标', async () => {
        await act(async () => {
            root.render(
                React.createElement(
                    LanguageProvider,
                    null,
                    React.createElement(ErrorListFiltersPanel, {
                        collapsible: true,
                        gradeSemester: '七年级上',
                        tag: '方程',
                        paperLevel: 'ALL',
                        questionTypes: ['calculation'],
                        subjectName: '数学',
                        tagSet: 'default',
                        onKnowledgeChange: vi.fn(),
                        onPaperLevelChange: vi.fn(),
                        onQuestionTypesChange: vi.fn(),
                    }),
                ),
            );
        });

        expect(container.querySelector('[data-testid="desktop-filters-active-count"]')?.textContent).toBe('3');
        const toggle = container.querySelector<HTMLButtonElement>('[data-testid="toggle-desktop-filters"]');
        expect(toggle?.getAttribute('aria-expanded')).toBe('true');

        await act(async () => { toggle!.click(); });
        expect(toggle?.getAttribute('aria-expanded')).toBe('false');
        expect(window.localStorage.getItem(DESKTOP_FILTERS_COLLAPSED_STORAGE_KEY)).toBe('true');
        expect(container.querySelector('[data-testid="knowledge-filter"]')).toBeNull();
    });
});
