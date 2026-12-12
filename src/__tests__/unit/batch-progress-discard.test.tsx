// @vitest-environment jsdom
/**
 * 多题批次进度中的逐题操作：待校对的题除「校对」外可直接放弃（删除）
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BatchProgress } from '@/components/import-batch/batch-progress';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { QuestionNumberingProvider } from '@/contexts/QuestionNumberingContext';
import type { ImportBatchDetail } from '@/lib/import/import-batch-types';
import type { ImportTaskSummary } from '@/lib/import/import-task-types';
import { translations } from '@/lib/translations';

let container: HTMLDivElement;
let root: Root;

const task = (id: string, key: string, status: ImportTaskSummary['status'] = 'review'): ImportTaskSummary => ({
    id,
    status,
    mode: 'review',
    subjectId: null,
    targetSubjectId: null,
    excerpt: `题目 ${id}`,
    batchId: 'batch-1',
    batchItemKey: key,
    error: null,
    errorItemId: null,
    errorItemShortId: null,
    errorItemSeqNo: null,
    notebookName: null,
    duplicate: false,
    hasResult: true,
    unread: false,
    attempts: 1,
    timings: {},
    createdAt: '2026-12-06T00:00:00.000Z',
    finishedAt: '2026-12-06T00:00:00.000Z',
});

const batch: ImportBatchDetail = {
    id: 'batch-1',
    source: 'text',
    splitter: 'local',
    status: 'started',
    phase: 'attention',
    mode: 'review',
    itemCount: 2,
    selectedCount: 2,
    counts: { total: 2, active: 0, review: 2, saved: 0, duplicate: 0, failed: 0 },
    // 识别中与保存中的题也允许中途放弃；下方用例单独覆盖
    excerpt: '题目 t1',
    error: null,
    unread: false,
    attempts: 1,
    createdAt: '2026-12-06T00:00:00.000Z',
    startedAt: '2026-12-06T00:00:00.000Z',
    version: 1,
    draft: {
        items: [
            { key: 'qa', label: null, text: '题目 t1', material: null, section: null, selected: true, regions: [], hasFigure: false, flags: [] },
            { key: 'qb', label: null, text: '题目 t2', material: null, section: null, selected: true, regions: [], hasFigure: false, flags: [] },
        ],
        ignored: [],
        warnings: [],
    },
    tasks: [task('t1', 'qa'), task('t2', 'qb')],
    imageData: null,
    images: null,
    subjectId: null,
    targetSubjectId: null,
    paperLevel: null,
};

const onDiscardOne = vi.fn();

beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    onDiscardOne.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => root.render(
        <LanguageProvider>
            <QuestionNumberingProvider>
                <BatchProgress
                    batch={batch}
                    image={null}
                    pages={null}
                    busy={false}
                    onRetryFailed={() => undefined}
                    onRetryOne={() => undefined}
                    onDiscardOne={onDiscardOne}
                    onConfirmAll={() => undefined}
                />
            </QuestionNumberingProvider>
        </LanguageProvider>,
    ));
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe('多题批次进度中的逐题操作', () => {
    it('待校对的题显示「校对」与「放弃此题」，点击放弃传入该题', async () => {
        const links = Array.from(container.querySelectorAll('a')).map((link) => link.textContent);
        expect(links).toContain(translations.zh.importBatch.review);
        const labels = Array.from(container.querySelectorAll('button')).map((button) => button.textContent);
        expect(labels.filter((label) => label === translations.zh.importBatch.discardItem)).toHaveLength(2);

        const discard = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === translations.zh.importBatch.discardItem)!;
        await act(async () => discard.click());
        expect(onDiscardOne).toHaveBeenCalledWith(batch.tasks[0]);
    });

    it('识别中与保存中的题也可中途放弃', async () => {
        const activeBatch: ImportBatchDetail = {
            ...batch,
            phase: 'processing',
            counts: { total: 2, active: 2, review: 0, saved: 0, duplicate: 0, failed: 0 },
            tasks: [task('t1', 'qa', 'analyzing'), task('t2', 'qb', 'saving')],
        };
        await act(async () => root.render(
            <LanguageProvider>
                <QuestionNumberingProvider>
                    <BatchProgress
                        batch={activeBatch}
                        image={null}
                        pages={null}
                        busy={false}
                        onRetryFailed={() => undefined}
                        onRetryOne={() => undefined}
                        onDiscardOne={onDiscardOne}
                        onConfirmAll={() => undefined}
                    />
                </QuestionNumberingProvider>
            </LanguageProvider>,
        ));
        const discardButtons = Array.from(container.querySelectorAll('button')).filter((button) => button.textContent === translations.zh.importBatch.discardItem);
        expect(discardButtons).toHaveLength(2);
        await act(async () => discardButtons[1].click());
        expect(onDiscardOne).toHaveBeenCalledWith(activeBatch.tasks[1]);
    });
});
