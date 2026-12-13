// @vitest-environment jsdom
/**
 * 草稿预审页疑错题/听力题快捷筛选：保留全部题目，仅按标记批量调整勾选状态
 */
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BatchDraftEditor } from '@/components/import-batch/batch-draft-editor';
import { LanguageProvider } from '@/contexts/LanguageContext';
import type { BatchDraft } from '@/lib/question-split/draft';
import { translations } from '@/lib/translations';

let container: HTMLDivElement;
let root: Root;

const baseBatch = {
    id: 'batch-filter-1',
    source: 'image' as const,
    subjectId: null,
    targetSubjectId: null,
    paperLevel: null,
};

const sampleDraft: BatchDraft = {
    items: [
        {
            key: 'q1',
            label: '1',
            text: 'Listening question 1',
            material: null,
            section: null,
            selected: true,
            regions: [{ x: 0, y: 0, width: 1, height: 0.2 }],
            hasFigure: false,
            isListening: true,
            flags: [],
        },
        {
            key: 'q2',
            label: '2',
            text: 'Marked wrong question',
            material: null,
            section: null,
            selected: true,
            regions: [{ x: 0, y: 0.25, width: 1, height: 0.2 }],
            hasFigure: false,
            hasMistakeMark: true,
            flags: [],
        },
        {
            key: 'q3',
            label: '3',
            text: 'Normal question without marks',
            material: null,
            section: null,
            selected: true,
            regions: [{ x: 0, y: 0.5, width: 1, height: 0.2 }],
            hasFigure: false,
            flags: [],
        },
        {
            key: 'q4',
            label: '4',
            text: 'Unlocated mistake question',
            material: null,
            section: null,
            selected: false,
            regions: [],
            hasFigure: false,
            hasMistakeMark: true,
            flags: ['unlocated'],
        },
    ],
    ignored: [],
    warnings: [],
};

function Harness({ initial }: { initial: BatchDraft }) {
    const [draft, setDraft] = useState<BatchDraft>(initial);
    return (
        <LanguageProvider>
            <BatchDraftEditor
                batch={baseBatch}
                draft={draft}
                onEdit={(change) => setDraft((current) => change(current))}
                onUndo={() => undefined}
                canUndo={false}
                saveState="saved"
                image={null}
                confirmBeforeImport={false}
                starting={null}
                onStart={() => undefined}
                onDiscard={() => undefined}
                analysisMode="ai"
                onAnalysisModeChange={() => undefined}
            />
        </LanguageProvider>
    );
}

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

describe('草稿预审页疑错题与听力题快捷筛选', () => {
    it('显示疑错题/听力徽章与快捷筛选按钮，点击后仅改变勾选状态并保留全部题目', async () => {
        await act(async () => root.render(<Harness initial={sampleDraft} />));

        const items = () => Array.from(container.querySelectorAll('[data-testid="draft-item"]'));
        expect(items()).toHaveLength(4);
        expect(container.textContent).toContain(translations.zh.importBatch.hasMistakeMark);
        expect(container.textContent).toContain(translations.zh.importBatch.isListening);

        const mistakeBtn = container.querySelector('[data-testid="draft-select-mistake-only"]') as HTMLButtonElement | null;
        const listeningBtn = container.querySelector('[data-testid="draft-deselect-listening"]') as HTMLButtonElement | null;
        expect(mistakeBtn?.textContent).toBe(translations.zh.importBatch.selectMistakeMarkedOnly.replace('{count}', '1'));
        expect(listeningBtn?.textContent).toBe(translations.zh.importBatch.deselectListening.replace('{count}', '1'));

        // 点击「取消勾选听力题」：仅取消第 1 题，其余题保持不变，按钮随后隐藏
        await act(async () => listeningBtn!.click());
        expect(items()).toHaveLength(4);
        expect(items().map((el) => el.getAttribute('data-selected'))).toEqual(['false', 'true', 'true', 'false']);
        expect(container.querySelector('[data-testid="draft-deselect-listening"]')).toBeNull();

        // 点击「只勾选疑错题」：仅保留可入库的疑错题（第 2 题），未定位的疑错题（第 4 题）与普通题均不勾选
        await act(async () => mistakeBtn!.click());
        expect(items()).toHaveLength(4);
        expect(items().map((el) => el.getAttribute('data-selected'))).toEqual(['false', 'true', 'false', 'false']);
    });

    it('没有疑错题与听力题标记时不渲染快捷筛选栏', async () => {
        const plainDraft: BatchDraft = {
            items: [
                {
                    key: 'p1',
                    label: '1',
                    text: 'Plain question',
                    material: null,
                    section: null,
                    selected: true,
                    regions: [{ x: 0, y: 0, width: 1, height: 0.3 }],
                    hasFigure: false,
                    flags: [],
                },
            ],
            ignored: [],
            warnings: [],
        };
        await act(async () => root.render(<Harness initial={plainDraft} />));
        expect(container.querySelector('[data-testid="draft-quick-filters"]')).toBeNull();
    });
});
