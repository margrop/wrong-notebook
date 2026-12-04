// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SharedBankPicker } from '@/components/banks/shared-bank-picker';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { apiClient } from '@/lib/api-client';
import { toast } from '@/lib/feedback';
import type { Notebook } from '@/types/api';

vi.mock('@/lib/api-client', () => ({ apiClient: { post: vi.fn() } }));
vi.mock('@/lib/frontend-logger', () => ({ frontendLogger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/feedback', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const index = {
    format: 'wrong-notebook-question-bank-index',
    version: 1,
    updatedAt: '2026-11-29',
    packages: [
        { id: 'p1', title: '小学数学题库', stage: 'primary', subject: 'math', count: 1, source: 'test', license: 'MIT', file: 'banks/a.json' },
    ],
};

const bankFile = {
    format: 'wrong-notebook-question-bank',
    version: 1,
    meta: { id: 'p1', title: '小学数学题库', stage: 'primary', subject: 'math', source: 'test', license: 'MIT' },
    questions: [{ text: '1 + 1 = ?', answer: '2' }],
};

const notebook: Notebook = {
    id: 'nb1',
    name: '我的错题本',
    userId: 'u1',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
        ok: true,
        json: async () => (String(url).includes('index.json') ? index : bankFile),
    })));
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

async function flushUntil(predicate: () => boolean) {
    for (let i = 0; i < 50; i += 1) {
        if (predicate()) return;
        await act(async () => { await Promise.resolve(); });
    }
    throw new Error('等待渲染超时');
}

async function render(notebooks: Notebook[]) {
    await act(async () => root.render(
        <LanguageProvider>
            <SharedBankPicker existingNames={[]} notebooks={notebooks} onImported={vi.fn()} />
        </LanguageProvider>,
    ));
    await flushUntil(() => container.textContent?.includes('小学数学题库') ?? false);
}

function findImportButton() {
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === '导入');
    if (!button) throw new Error('未找到导入按钮');
    return button;
}

describe('共享题库导入', () => {
    it('勾选同时写入错题本后提交目标错题本', async () => {
        vi.mocked(apiClient.post).mockResolvedValue({ bank: { name: '小学数学题库', questionCount: 1 }, errorItemsCreated: 1, duplicates: 0 });
        await render([notebook]);

        const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
        await act(async () => checkbox.click());
        expect(container.textContent).toContain('目标错题本');

        await act(async () => findImportButton().click());
        await flushUntil(() => vi.mocked(apiClient.post).mock.calls.length > 0);

        expect(apiClient.post).toHaveBeenCalledWith(
            '/api/question-banks',
            expect.objectContaining({ addToErrorItems: true, notebookId: 'nb1' }),
            expect.objectContaining({ timeout: 300_000 }),
        );
    });

    it('不勾选时只导入题库，不写入错题本', async () => {
        vi.mocked(apiClient.post).mockResolvedValue({ bank: { name: '小学数学题库', questionCount: 1 }, errorItemsCreated: 0, duplicates: 0 });
        await render([notebook]);

        await act(async () => findImportButton().click());
        await flushUntil(() => vi.mocked(apiClient.post).mock.calls.length > 0);

        expect(apiClient.post).toHaveBeenCalledWith(
            '/api/question-banks',
            expect.objectContaining({ addToErrorItems: false, notebookId: undefined }),
            expect.objectContaining({ timeout: 300_000 }),
        );
    });

    it('勾选但无错题本时提示选择目标错题本', async () => {
        await render([]);

        const checkbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
        await act(async () => checkbox.click());
        await act(async () => findImportButton().click());

        expect(toast.error).toHaveBeenCalledWith('勾选「同时写入错题本」后需选择目标错题本。');
        expect(apiClient.post).not.toHaveBeenCalled();
    });
});
