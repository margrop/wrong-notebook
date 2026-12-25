// @vitest-environment jsdom
/**
 * 数据备份入口、导入结果摘要弹窗与学生极简导出单元测试（#390）
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';

const mocks = vi.hoisted(() => ({
    downloadFile: vi.fn(),
    postRaw: vi.fn(),
    confirmDialog: vi.fn(),
    toastSuccess: vi.fn(),
    toastError: vi.fn(),
    toastInfo: vi.fn(),
}));

vi.mock('@/lib/download-file', () => ({
    downloadFile: mocks.downloadFile,
}));
vi.mock('@/lib/api-client', () => ({
    apiClient: { postRaw: mocks.postRaw, get: vi.fn().mockResolvedValue({}) },
    ApiError: class ApiError extends Error { status = 500; data: unknown = null; },
}));
vi.mock('@/lib/hooks/use-running-task', () => ({
    useRunningTask: () => ({ running: false, refresh: vi.fn() }),
}));
vi.mock('@/lib/feedback', () => ({
    confirmDialog: mocks.confirmDialog,
    toast: { success: mocks.toastSuccess, error: mocks.toastError, info: mocks.toastInfo },
}));
vi.mock('@/lib/frontend-logger', () => ({
    frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/contexts/ThemeContext', () => ({
    useTheme: () => ({ preference: 'system', setPreference: vi.fn() }),
}));
vi.mock('@/components/settings/account-settings', () => ({
    AccountSettings: () => <div data-testid="mock-account-settings" />,
}));
vi.mock('@/components/settings/account-logout-setting', () => ({
    AccountLogoutSetting: () => <div data-testid="mock-account-logout" />,
}));

import { StudentSimpleSettings } from '@/components/settings/student-simple-settings';
import { DataBackupSettings } from '@/components/settings/data-backup-settings';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    mocks.downloadFile.mockResolvedValue(true);
    mocks.confirmDialog.mockResolvedValue(true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

describe('数据备份与导出 UX 优化 (#390)', () => {
    it('学生极简设置页提供直接导出个人数据入口', async () => {
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <StudentSimpleSettings advancedToolsEnabled={false} onAdvancedToolsChange={vi.fn()} />
                </LanguageProvider>,
            );
        });

        const exportBtn = container.querySelector<HTMLButtonElement>('[data-testid="student-export-data-button"]');
        expect(exportBtn).not.toBeNull();

        await act(async () => {
            exportBtn!.click();
        });

        expect(mocks.downloadFile).toHaveBeenCalledWith('/api/export?compress=gzip', 'wrong-notebook-export.json');
        expect(mocks.toastSuccess).toHaveBeenCalledTimes(1);
    });

    it('DataBackupSettings 展示存储与迁移说明，导入成功后弹出结果摘要框而不立即刷新', async () => {
        mocks.postRaw.mockResolvedValueOnce({
            stats: {
                subjectsCreated: 2,
                tagsCreated: 5,
                errorItemsCreated: 10,
                reviewSchedulesCreated: 3,
                practiceRecordsCreated: 4,
                examPapersCreated: 1,
                ttsSpeechesImported: 0,
                duplicateErrorItems: 2,
            },
        });

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <DataBackupSettings isAdmin={false} userId="u1" userEmail="student@example.com" />
                </LanguageProvider>,
            );
        });

        expect(container.querySelector('[data-testid="data-storage-hint"]')).not.toBeNull();

        const fileInput = container.querySelector<HTMLInputElement>('#import-file-input')!;
        const file = new File([JSON.stringify({ user: { email: 'student@example.com' } })], 'very-long-backup-filename-2026-12-25.json', { type: 'application/json' });
        Object.defineProperty(file, 'arrayBuffer', {
            value: async () => new TextEncoder().encode(JSON.stringify({ user: { email: 'student@example.com' } })).buffer,
        });
        Object.defineProperty(fileInput, 'files', { value: [file], configurable: true });

        await act(async () => {
            fileInput.dispatchEvent(new Event('change', { bubbles: true }));
        });

        const importBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('导入数据'));
        expect(importBtn).toBeDefined();

        await act(async () => {
            importBtn!.click();
        });

        const dialog = document.body.querySelector('[data-testid="import-result-dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.textContent).toContain('10');
        expect(dialog?.textContent).toContain('2');
    });
});
