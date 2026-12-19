// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UploadZone } from '@/components/upload-zone';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { translations } from '@/lib/translations';

vi.mock('@/lib/feedback', () => ({ toast: { error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.clearAllMocks();
});

describe('UploadZone 手机端极简拍照模式', () => {
    it('传入 onOpenFileImport 时，与相册并排显示弱化的导入文件入口并触发回调', async () => {
        const onOpenFileImport = vi.fn();
        await act(async () => root.render(
            <LanguageProvider>
                <UploadZone
                    onImageSelect={vi.fn()}
                    isAnalyzing={false}
                    mobileCaptureOnly
                    onOpenFileImport={onOpenFileImport}
                />
            </LanguageProvider>,
        ));

        const albumBtn = container.querySelector('[data-testid="mobile-album-cta"]') as HTMLButtonElement | null;
        const fileImportBtn = container.querySelector('[data-testid="mobile-file-import-cta"]') as HTMLButtonElement | null;
        expect(albumBtn).not.toBeNull();
        expect(fileImportBtn).not.toBeNull();
        expect(albumBtn?.parentElement).toBe(fileImportBtn?.parentElement);
        expect(fileImportBtn?.textContent).toContain(translations.zh.upload.mobileFileImport);

        act(() => fileImportBtn?.click());
        expect(onOpenFileImport).toHaveBeenCalledTimes(1);
    });

    it('未传 onOpenFileImport 时不渲染导入文件按钮', async () => {
        await act(async () => root.render(
            <LanguageProvider>
                <UploadZone
                    onImageSelect={vi.fn()}
                    isAnalyzing={false}
                    mobileCaptureOnly
                />
            </LanguageProvider>,
        ));

        expect(container.querySelector('[data-testid="mobile-album-cta"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="mobile-file-import-cta"]')).toBeNull();
    });

    it('识别中时禁用导入文件按钮', async () => {
        const onOpenFileImport = vi.fn();
        await act(async () => root.render(
            <LanguageProvider>
                <UploadZone
                    onImageSelect={vi.fn()}
                    isAnalyzing
                    mobileCaptureOnly
                    onOpenFileImport={onOpenFileImport}
                />
            </LanguageProvider>,
        ));

        const fileImportBtn = container.querySelector('[data-testid="mobile-file-import-cta"]') as HTMLButtonElement | null;
        expect(fileImportBtn?.disabled).toBe(true);
    });
});
