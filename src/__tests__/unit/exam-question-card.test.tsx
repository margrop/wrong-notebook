// @vitest-environment jsdom
/**
 * ExamQuestionCard：作答切图点击放大
 * 验证切图渲染为可点击按钮，点击后打开 ImageViewer，关闭按钮可退出。
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ExamQuestionCard } from '@/components/exam/exam-question-card';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { translations } from '@/lib/translations';
import type { ExamQuestionDetail } from '@/types/api';

vi.mock('@/lib/api-client', () => ({ apiClient: { post: vi.fn() } }));
vi.mock('@/lib/frontend-logger', () => ({ frontendLogger: { error: vi.fn() } }));

let root: Root;
let container: HTMLDivElement;

const question: ExamQuestionDetail = {
    id: 'q1',
    order: 1,
    errorItemId: null,
    sourceShortId: 'A1X',
    status: 'ready',
    questionText: '求矩形面积。',
    answerText: '35',
    analysis: '长乘宽。',
    error: null,
    notebookName: null,
    attempts: [],
    answerCrops: [{ id: 'crop1', questionId: 'q1', image: 'data:image/png;base64,AAAA', source: 'manual' }],
};

async function renderCard() {
    await act(async () => {
        root.render(
            <LanguageProvider>
                <ExamQuestionCard paperId="p1" question={question} />
            </LanguageProvider>,
        );
    });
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

describe('ExamQuestionCard 作答切图', () => {
    it('未录入正式结果也显示已保存的新评语，替代上一条历史评语', async () => {
        const aiReview = JSON.stringify({
            verdict: 'correct', scorePercent: 100, score: null, parts: [], comment: '新的判定', confirmed: false,
        });
        await act(async () => root.render(<LanguageProvider>
            <ExamQuestionCard paperId="p1" question={{
                ...question, answerCrops: [{ ...question.answerCrops![0], aiReview }],
                attempts: [{ id: 'a', result: 'wrong', createdAt: '2026-01-01', mistakeAnalysis: '旧判定' }],
            }} />
        </LanguageProvider>));
        expect(container.textContent).toContain('新的判定');
        expect(container.textContent).not.toContain('旧判定');
    });

    it('点击切图打开大图查看器并可关闭', async () => {
        await renderCard();
        const crop = container.querySelector(`[aria-label="${translations.zh.exam.answerUpload.viewCrop}"]`) as HTMLButtonElement;
        expect(crop).toBeTruthy();
        await act(async () => crop.click());
        const fullSize = container.querySelector('img[alt="Full size"]');
        expect(fullSize).toBeTruthy();
        expect(fullSize?.getAttribute('src')).toBe(question.answerCrops![0].image);
        const close = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes(translations.zh.detail.close));
        expect(close).toBeTruthy();
        await act(async () => close!.click());
        expect(container.querySelector('img[alt="Full size"]')).toBeNull();
    });
});
