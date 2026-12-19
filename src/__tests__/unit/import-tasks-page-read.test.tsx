// @vitest-environment jsdom
/**
 * 识别任务列表页的自动已读逻辑：
 * 打开列表即清除已保存任务与全部完成批次的未读标记（含关联错题已删除的孤立已保存任务），
 * 待校对、失败、待确认分题等仍需人工处理的项目保持未读。
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImportBatchSummary } from '@/lib/import/import-batch-types';
import type { ImportTaskListResponse, ImportTaskSummary } from '@/lib/import/import-task-types';

const mocks = vi.hoisted(() => ({
    listData: null as ImportTaskListResponse | null,
    refresh: vi.fn(),
    markImportTaskRead: vi.fn(async () => undefined),
    markImportBatchRead: vi.fn(async () => undefined),
}));

vi.mock('next/link', () => ({
    default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
        <a href={href} {...rest}>{children}</a>
    ),
}));
vi.mock('next/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
vi.mock('@/lib/page-title', () => ({ usePageTitle: vi.fn() }));
vi.mock('@/lib/hooks/use-now', () => ({ useNow: () => Date.now() }));
vi.mock('@/lib/hooks/use-list-return-position', () => ({
    useSimpleListReturnPosition: () => ({
        storageKey: 'import-tasks',
        highlightedId: null,
        recordNavigation: vi.fn(),
        recordFilter: vi.fn(),
    }),
}));
vi.mock('@/lib/hooks/use-import-tasks', () => ({
    useImportTaskList: () => ({ data: mocks.listData, error: false, refresh: mocks.refresh }),
}));
vi.mock('@/lib/hooks/use-import-task-actions', () => ({
    useImportTaskActions: () => ({
        openReview: vi.fn(),
        viewItem: vi.fn(),
        markRead: vi.fn(),
        retry: vi.fn(),
        discard: vi.fn(),
    }),
}));
vi.mock('@/lib/import/import-task-client', async () => {
    const actual = await vi.importActual<typeof import('@/lib/import/import-task-client')>('@/lib/import/import-task-client');
    return { ...actual, markImportTaskRead: mocks.markImportTaskRead };
});
vi.mock('@/lib/import/import-batch-client', async () => {
    const actual = await vi.importActual<typeof import('@/lib/import/import-batch-client')>('@/lib/import/import-batch-client');
    return { ...actual, markImportBatchRead: mocks.markImportBatchRead };
});

import { LanguageProvider } from '@/contexts/LanguageContext';
import { QuestionNumberingProvider } from '@/contexts/QuestionNumberingContext';
import { TimeZoneProvider } from '@/contexts/TimeZoneContext';
import ImportTasksPage from '@/app/import-tasks/page';

let container: HTMLDivElement;
let root: Root;

const makeTask = (overrides: Partial<ImportTaskSummary> & { id: string; status: ImportTaskSummary['status'] }): ImportTaskSummary => ({
    mode: 'review',
    subjectId: null,
    targetSubjectId: null,
    excerpt: `题目 ${overrides.id}`,
    batchId: null,
    batchItemKey: null,
    error: null,
    errorItemId: null,
    errorItemShortId: null,
    errorItemSeqNo: null,
    notebookName: null,
    duplicate: false,
    hasResult: true,
    unread: true,
    attempts: 1,
    timings: {},
    createdAt: '2026-12-19T00:00:00.000Z',
    finishedAt: '2026-12-19T00:01:00.000Z',
    ...overrides,
});

const makeBatch = (overrides: Partial<ImportBatchSummary> & { id: string; phase: ImportBatchSummary['phase'] }): ImportBatchSummary => ({
    source: 'image',
    splitter: 'ai',
    status: overrides.phase === 'draft' ? 'draft' : 'started',
    mode: 'review',
    itemCount: 2,
    selectedCount: 2,
    counts: { total: 2, active: 0, review: overrides.phase === 'attention' ? 1 : 0, saved: overrides.phase === 'done' ? 2 : 0, duplicate: 0, failed: 0 },
    excerpt: `批次 ${overrides.id}`,
    error: null,
    unread: true,
    attempts: 1,
    createdAt: '2026-12-19T00:00:00.000Z',
    startedAt: '2026-12-19T00:00:00.000Z',
    ...overrides,
});

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mocks.markImportTaskRead.mockClear();
    mocks.markImportBatchRead.mockClear();
});

afterEach(async () => {
    await act(async () => {
        root.unmount();
    });
    container.remove();
    mocks.listData = null;
});

describe('ImportTasksPage 自动清除已完成项未读标记', () => {
    it('打开列表页自动标已读已保存任务（含已删错题）与全部完成批次，保留待校对/失败/待确认项未读', async () => {
        mocks.listData = {
            activeCount: 0,
            unreadCount: 6,
            tasks: [
                makeTask({ id: 'saved-with-item', status: 'saved', errorItemId: 'item-1', unread: true }),
                makeTask({ id: 'saved-deleted-item', status: 'saved', errorItemId: null, unread: true }),
                makeTask({ id: 'saved-already-read', status: 'saved', errorItemId: 'item-2', unread: false }),
                makeTask({ id: 'pending-review', status: 'review', unread: true }),
                makeTask({ id: 'failed-task', status: 'failed', unread: true }),
            ],
            batches: [
                makeBatch({ id: 'batch-done', phase: 'done', unread: true }),
                makeBatch({ id: 'batch-done-read', phase: 'done', unread: false }),
                makeBatch({ id: 'batch-draft', phase: 'draft', unread: true }),
                makeBatch({ id: 'batch-attention', phase: 'attention', unread: true }),
            ],
        };

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <TimeZoneProvider>
                        <QuestionNumberingProvider>
                            <ImportTasksPage />
                        </QuestionNumberingProvider>
                    </TimeZoneProvider>
                </LanguageProvider>,
            );
        });

        expect(mocks.markImportTaskRead).toHaveBeenCalledTimes(2);
        expect(mocks.markImportTaskRead).toHaveBeenCalledWith('saved-with-item');
        expect(mocks.markImportTaskRead).toHaveBeenCalledWith('saved-deleted-item');

        expect(mocks.markImportBatchRead).toHaveBeenCalledTimes(1);
        expect(mocks.markImportBatchRead).toHaveBeenCalledWith('batch-done');
    });
});
