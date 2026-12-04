// @vitest-environment jsdom
/**
 * ExamAnswerUploadDialog：试卷作答照片上传与人工框选
 * 验证 1-based 题号、连续无二维码照片分配递增页号、切换题目重置框选区域、单页失败容错汇总。
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExamAnswerUploadDialog } from '@/components/exam/exam-answer-upload-dialog';
import { LanguageProvider } from '@/contexts/LanguageContext';
import type { ImageRegion } from '@/lib/image-crop';
import type { ExamAnswerSheet, ExamPaperDetail, ExamQuestionDetail } from '@/types/api';

const mocks = vi.hoisted(() => ({
    post: vi.fn(),
    preparePhoto: vi.fn(),
    scanExamQrAnchors: vi.fn(),
    photoDataUrl: vi.fn(),
    cropAnswerDataUrl: vi.fn(),
    renderPdfPageBlobs: vi.fn(),
    cropRegionFromDataUrl: vi.fn(),
}));

vi.mock('@/components/exam/answer-upload/image-processing', () => ({
    preparePhoto: mocks.preparePhoto,
    scanExamQrAnchors: mocks.scanExamQrAnchors,
    photoDataUrl: mocks.photoDataUrl,
    cropAnswerDataUrl: mocks.cropAnswerDataUrl,
    renderPdfPageBlobs: mocks.renderPdfPageBlobs,
    cropRegionFromDataUrl: mocks.cropRegionFromDataUrl,
}));
vi.mock('@/lib/api-client', () => ({ apiClient: { post: mocks.post, patch: vi.fn(), delete: vi.fn() } }));
vi.mock('@/components/region-selector', () => ({
    RegionSelector: ({ onChange }: { onChange: (regions: ImageRegion[]) => void }) => (
        <button type="button" onClick={() => onChange([{ x: 0.1, y: 0.1, width: 0.6, height: 0.6 }])}>draw-region</button>
    ),
}));

let container: HTMLDivElement;
let root: Root;

interface UploadBody {
    page: number;
    image: string;
    width: number;
    height: number;
    anchors: unknown[];
    crops: Array<{ questionId: string; image: string; source: string }>;
}

function makeQuestion(id: string, order: number): ExamQuestionDetail {
    return {
        id,
        order,
        errorItemId: null,
        sourceShortId: `#${order}`,
        status: 'ready',
        questionText: `题目 ${order}`,
        answerText: null,
        analysis: null,
        error: null,
        notebookName: null,
        attempts: [],
    };
}

function makePaper(answerSheets: ExamAnswerSheet[] = []): ExamPaperDetail {
    return {
        id: 'paper-1',
        title: '测试试卷',
        status: 'ready',
        scope: 'all',
        difficulty: 'medium',
        mode: 'original',
        requestedCount: 2,
        groupByType: false,
        resultsRecordedAt: null,
        createdAt: '2026-12-03T00:00:00Z',
        questions: [makeQuestion('q1', 1), makeQuestion('q2', 2)],
        answerSheets,
    };
}

function makeSheet(page: number): ExamAnswerSheet {
    return {
        id: `sheet-${page}`,
        page,
        image: 'data:image/jpeg;base64,AAAA',
        width: 100,
        height: 100,
        createdAt: '2026-12-03T00:00:00Z',
        crops: [],
    };
}

function buttonWithText(text: string): HTMLButtonElement {
    const found = Array.from(document.body.querySelectorAll('button')).find((element) => element.textContent?.trim().includes(text));
    if (!(found instanceof HTMLButtonElement)) throw new Error(`找不到按钮：${text}`);
    return found;
}

async function renderDialog(paper: ExamPaperDetail, onChanged: () => void = vi.fn()) {
    await act(async () => {
        root.render(
            <LanguageProvider>
                <ExamAnswerUploadDialog paper={paper} open onClose={() => {}} onChanged={onChanged} />
            </LanguageProvider>,
        );
    });
}

async function click(element: HTMLElement) {
    await act(async () => { element.click(); });
}

async function uploadFiles(files: File[]) {
    const input = document.body.querySelector('input[type="file"]:not([capture])');
    if (!(input instanceof HTMLInputElement)) throw new Error('找不到文件输入框');
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    const { promise, resolve } = Promise.withResolvers<void>();
    setTimeout(resolve, 25);
    await act(async () => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await promise;
    });
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mocks.preparePhoto.mockResolvedValue({
        canvas: document.createElement('canvas'),
        imageData: {} as ImageData,
        width: 100,
        height: 100,
    });
    mocks.scanExamQrAnchors.mockReturnValue([]);
    mocks.photoDataUrl.mockReturnValue('data:image/jpeg;base64,AAAA');
    mocks.cropAnswerDataUrl.mockReturnValue('data:image/png;base64,BBBB');
    mocks.renderPdfPageBlobs.mockResolvedValue([]);
    mocks.cropRegionFromDataUrl.mockResolvedValue('data:image/png;base64,CCCC');
    mocks.post.mockImplementation(async (...args: unknown[]) => {
        const body = args[1] as UploadBody;
        return {
            sheet: {
                id: `sheet-${body.page}`,
                page: body.page,
                image: body.image,
                width: body.width,
                height: body.height,
                createdAt: '2026-12-03T00:00:00Z',
                crops: body.crops.map((crop, index) => ({ ...crop, id: `crop-${index}` })),
            },
        };
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

describe('ExamAnswerUploadDialog', () => {
    it('拍照入口单独唤起后置摄像头，相册/PDF 入口保留多选', async () => {
        await renderDialog(makePaper());

        const camera = document.body.querySelector('input[type="file"][capture="environment"]');
        expect(camera).toBeInstanceOf(HTMLInputElement);
        expect(camera!.getAttribute('accept')).toBe('image/*');
        const album = document.body.querySelector('input[type="file"]:not([capture])');
        expect(album).toBeInstanceOf(HTMLInputElement);
        expect(album!.hasAttribute('multiple')).toBe(true);
        expect(buttonWithText('拍照').disabled).toBe(false);
    });

    it('题号按卷内 1-based 顺序显示，单页卡片使用本页切图计数', async () => {
        await renderDialog(makePaper([makeSheet(1)]));

        expect(buttonWithText('1. 手动框选').textContent?.trim()).toBe('1. 手动框选');
        expect(buttonWithText('2. 手动框选').textContent?.trim()).toBe('2. 手动框选');
        expect(document.body.textContent).toContain('本页切出 0 题');
    });

    it('切换题目后重置人工框选区域，需重新画框才能保存', async () => {
        await renderDialog(makePaper([makeSheet(1)]));

        await click(buttonWithText('1. 手动框选'));
        const save = buttonWithText('保存作答区域');
        expect(save.disabled).toBe(true);

        await click(buttonWithText('draw-region'));
        expect(buttonWithText('保存作答区域').disabled).toBe(false);

        // 切到第 2 题时 ManualAnswerCrop 按题目+照片页重建，旧选区应清空
        await click(buttonWithText('2. 手动框选'));
        expect(buttonWithText('保存作答区域').disabled).toBe(true);
    });

    it('连续上传多张无二维码照片时页号递增，后页不覆盖前页', async () => {
        const onChanged = vi.fn();
        await renderDialog(makePaper(), onChanged);
        await uploadFiles([
            new File(['a'], 'page-a.png', { type: 'image/png' }),
            new File(['b'], 'page-b.png', { type: 'image/png' }),
        ]);

        expect(mocks.post).toHaveBeenCalledTimes(2);
        const pages = mocks.post.mock.calls.map((call) => (call[1] as UploadBody).page);
        expect(pages).toEqual([1, 2]);
        expect(document.body.textContent).toContain('第 1 页');
        expect(document.body.textContent).toContain('第 2 页');
        expect(onChanged).toHaveBeenCalledTimes(1);
    });

    it('单页上传失败不影响后续页，并汇总成功与失败页数', async () => {
        mocks.post.mockRejectedValueOnce(new Error('上传失败'));
        const onChanged = vi.fn();
        await renderDialog(makePaper(), onChanged);
        await uploadFiles([
            new File(['a'], 'page-a.png', { type: 'image/png' }),
            new File(['b'], 'page-b.png', { type: 'image/png' }),
        ]);

        expect(mocks.post).toHaveBeenCalledTimes(2);
        expect(document.body.textContent).toContain('已保存 1 页，1 页失败');
        expect(onChanged).toHaveBeenCalledTimes(1);
    });
});
