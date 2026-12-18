// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminUserStats } from '@/types/api';

const mocks = vi.hoisted(() => ({
    switchViewingAs: vi.fn(),
}));

vi.mock('@/contexts/AdminViewAsContext', () => ({
    useAdminViewAs: () => ({ switchViewingAs: mocks.switchViewingAs, exiting: false }),
}));
vi.mock('@/contexts/TimeZoneContext', () => ({
    useTimeZone: () => ({ timeZone: 'Asia/Shanghai' }),
}));

import { LanguageProvider } from '@/contexts/LanguageContext';
import { UserTable } from '@/components/admin/admin-user-table';

const sampleUsers: AdminUserStats[] = [
    {
        id: 'admin-1',
        name: '家长',
        email: 'admin@example.com',
        role: 'admin',
        isActive: true,
        notebookCount: 1,
        errorCount: 0,
        recentErrorCount: 0,
        masteryRate: 0,
        dueReviewCount: 0,
        practiceCount: 0,
        createdAt: '2026-12-01T00:00:00Z',
        educationStage: null,
        enrollmentYear: null,
    },
    {
        id: 'child-1',
        name: '小明',
        email: 'child1@example.com',
        role: 'user',
        isActive: true,
        notebookCount: 3,
        errorCount: 25,
        recentErrorCount: 6,
        masteryRate: 64,
        dueReviewCount: 4,
        practiceCount: 12,
        createdAt: '2026-12-01T00:00:00Z',
        educationStage: null,
        enrollmentYear: null,
    },
    {
        id: 'child-disabled',
        name: '停用账号',
        email: 'disabled@example.com',
        role: 'user',
        isActive: false,
        notebookCount: 1,
        errorCount: 2,
        recentErrorCount: 0,
        masteryRate: 50,
        dueReviewCount: 1,
        practiceCount: 0,
        createdAt: '2026-12-01T00:00:00Z',
        educationStage: null,
        enrollmentYear: null,
    },
];

describe('Admin UserTable (#254)', () => {
    let container: HTMLDivElement;
    let root: ReturnType<typeof createRoot>;

    beforeEach(() => {
        vi.clearAllMocks();
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => { root.unmount(); });
        container.remove();
    });

    it('移动端未展开即可见待复习/近7天新增/掌握率，且仅启用学生账号展示切换视角按钮', async () => {
        await act(async () => {
            root.render(
                React.createElement(
                    LanguageProvider,
                    null,
                    React.createElement(UserTable, { users: sampleUsers, onViewDetail: vi.fn() }),
                ),
            );
        });

        const metrics = container.querySelector('[data-testid="mobile-core-metrics-child-1"]');
        expect(metrics?.textContent).toContain('4');
        expect(metrics?.textContent).toContain('+6');
        expect(metrics?.textContent).toContain('64%');

        // 仅启用的学生账号有切换按钮
        expect(container.querySelector('[data-testid="switch-view-as-desktop-admin-1"]')).toBeNull();
        expect(container.querySelector('[data-testid="switch-view-as-desktop-child-disabled"]')).toBeNull();
        expect(container.querySelector('[data-testid="switch-view-as-mobile-admin-1"]')).toBeNull();
        expect(container.querySelector('[data-testid="switch-view-as-mobile-child-disabled"]')).toBeNull();

        const desktopBtn = container.querySelector<HTMLButtonElement>('[data-testid="switch-view-as-desktop-child-1"]');
        const mobileBtn = container.querySelector<HTMLButtonElement>('[data-testid="switch-view-as-mobile-child-1"]');
        expect(desktopBtn).not.toBeNull();
        expect(mobileBtn).not.toBeNull();

        await act(async () => {
            desktopBtn!.click();
            mobileBtn!.click();
        });
        expect(mocks.switchViewingAs).toHaveBeenCalledTimes(2);
        expect(mocks.switchViewingAs).toHaveBeenCalledWith('child-1');
    });
});
