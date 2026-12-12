// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackgroundTask } from '@/lib/background-tasks';

const mocks = vi.hoisted(() => ({
    tasks: [] as BackgroundTask[],
    listeners: new Set<(next: BackgroundTask[]) => void>(),
}));

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ status: 'authenticated' }) }));
vi.mock('next/link', () => ({
    default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) =>
        React.createElement('a', { href, ...props }, children),
}));
vi.mock('@/contexts/TimeZoneContext', () => ({ useTimeZone: () => ({ timeZone: 'Asia/Shanghai' }) }));
vi.mock('@/lib/background-task-store', () => ({
    backgroundTaskStore: {
        getSnapshot: () => mocks.tasks,
        subscribe: (listener: (next: BackgroundTask[]) => void) => {
            mocks.listeners.add(listener);
            listener(mocks.tasks);
            return () => mocks.listeners.delete(listener);
        },
        refresh: vi.fn(),
    },
}));

import { LanguageProvider } from '@/contexts/LanguageContext';
import { BackgroundTasksButton } from '@/components/background-tasks-button';

describe('BackgroundTasksButton (#257)', () => {
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;

    beforeEach(() => {
        mocks.tasks = [];
        mocks.listeners.clear();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => { root.unmount(); });
        container.remove();
    });

    it('无任务时不渲染右下角悬浮按钮', async () => {
        await act(async () => {
            root.render(React.createElement(LanguageProvider, null, React.createElement(BackgroundTasksButton)));
        });
        expect(container.querySelector('button')).toBeNull();
    });

    it('有任务时显示按钮，打开弹窗包含前往 /import-tasks 的直达链接', async () => {
        mocks.tasks = [{
            id: 't1',
            userId: 'u1',
            kind: 'exam',
            status: 'running',
            subject: '数学周末卷',
            startedAt: new Date().toISOString(),
            finishedAt: null,
            error: null,
            link: '/exams/e1',
            progress: { done: 1, total: 5, failed: 0 },
        } as unknown as BackgroundTask];

        await act(async () => {
            root.render(React.createElement(LanguageProvider, null, React.createElement(BackgroundTasksButton)));
        });
        const btn = container.querySelector('button');
        expect(btn).not.toBeNull();

        await act(async () => {
            btn!.click();
        });
        const importLink = document.body.querySelector('a[href="/import-tasks"]');
        expect(importLink).not.toBeNull();
    });
});
