// @vitest-environment jsdom
/**
 * 举一反三练习：读取上次生成的题目、生成新题、本地比对或 AI 判题、直接看答案
 */
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { translations } from '@/lib/translations';
import {
    PRACTICE_DIFFICULTY_STORAGE_KEY,
    PRACTICE_SOURCE_STORAGE_KEY,
    usePracticeSession,
} from '@/lib/hooks/use-practice-session';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));

vi.mock('@/lib/api-client', () => ({
    apiClient: { get: mocks.get, post: mocks.post },
    ApiError: class ApiError extends Error {
        status: number;
        statusText: string;
        data: unknown;
        constructor(status: number, statusText: string, data: unknown) {
            super('ApiError');
            this.status = status;
            this.statusText = statusText;
            this.data = data;
        }
    },
}));
vi.mock('@/lib/frontend-logger', () => ({ frontendLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

type Session = ReturnType<typeof usePracticeSession>;

const generated = { questionText: '3 + 4 = ?', answerText: '7', analysis: '加法', subject: '数学', knowledgePoints: [], generatedAt: '2026-10-31T00:00:00Z' };
const lastPractice = { questionText: '上次的题', answerText: '5', analysis: '上次解析', subject: '数学', difficulty: 'hard', source: 'bankVariant', generatedAt: '2026-10-30T00:00:00Z' };

let root: Root;
let container: HTMLDivElement;
let session: Session;

function Probe({ id }: { id: string | null }) {
    const value = usePracticeSession(id);
    useEffect(() => { session = value; });
    return null;
}

async function render(id: string | null = 'item-1') {
    await act(async () => {
        root.render(<LanguageProvider><Probe id={id} /></LanguageProvider>);
    });
}

/** 按地址返回设置和上次练习 */
function mockGet(practice: unknown = null) {
    mocks.get.mockImplementation(async (url: string) => (
        url === '/api/settings' ? { timeouts: { analyze: 60000 } }
            : url === '/api/tasks' ? { tasks: [] }
            : { practice }
    ));
}

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockGet();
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

describe('usePracticeSession', () => {
    it('进入页面时显示上次生成的题目和难度', async () => {
        mockGet(lastPractice);
        await render();

        expect(mocks.get).toHaveBeenCalledWith('/api/practice/generate?errorItemId=item-1');
        expect(session.question?.questionText).toBe('上次的题');
        expect(session.difficulty).toBe('hard');
        expect(session.generatedDifficulty).toBe('hard');
        expect(session.generatedAt).toBe(lastPractice.generatedAt);
        expect(session.loadingCached).toBe(false);
    });

    it('选择来源和难度后写入浏览器，新进入另一道错题时沿用', async () => {
        await render();
        await act(async () => {
            session.setSource('bank');
            session.setDifficulty('easy');
        });
        expect(localStorage.getItem(PRACTICE_SOURCE_STORAGE_KEY)).toBe('bank');
        expect(localStorage.getItem(PRACTICE_DIFFICULTY_STORAGE_KEY)).toBe('easy');

        await act(async () => root.unmount());
        root = createRoot(container);
        mocks.post.mockResolvedValueOnce(generated);
        await render('item-2');

        expect(session.source).toBe('bank');
        expect(session.difficulty).toBe('easy');
        await act(async () => session.generateQuestion());
        expect(mocks.post).toHaveBeenCalledWith('/api/practice/generate',
            { errorItemId: 'item-2', language: expect.any(String), difficulty: 'easy', source: 'bank' },
            { timeout: 60000, recoverable: true });
    });

    it('查看有练习记录的错题不覆盖浏览器默认值，无记录的另一道错题沿用默认值', async () => {
        localStorage.setItem(PRACTICE_SOURCE_STORAGE_KEY, 'bank');
        localStorage.setItem(PRACTICE_DIFFICULTY_STORAGE_KEY, 'easy');
        mockGet(lastPractice);
        await render('item-1');

        expect(session.source).toBe('bankVariant');
        expect(session.difficulty).toBe('hard');
        expect(localStorage.getItem(PRACTICE_SOURCE_STORAGE_KEY)).toBe('bank');
        expect(localStorage.getItem(PRACTICE_DIFFICULTY_STORAGE_KEY)).toBe('easy');

        await act(async () => root.unmount());
        root = createRoot(container);
        mockGet();
        await render('item-2');

        expect(session.source).toBe('bank');
        expect(session.difficulty).toBe('easy');
    });

    it('保存的来源或难度不合法时回退默认值', async () => {
        localStorage.setItem(PRACTICE_SOURCE_STORAGE_KEY, 'not-a-source');
        localStorage.setItem(PRACTICE_DIFFICULTY_STORAGE_KEY, 'not-a-difficulty');
        await render();

        expect(session.source).toBe('ai');
        expect(session.difficulty).toBe('medium');
    });

    it('查看上次练习后修改来源，保留该错题上次的难度', async () => {
        localStorage.setItem(PRACTICE_DIFFICULTY_STORAGE_KEY, 'easy');
        mockGet(lastPractice);
        await render();

        await act(async () => session.setSource('ai'));

        expect(session.source).toBe('ai');
        expect(session.difficulty).toBe('hard');
        expect(localStorage.getItem(PRACTICE_DIFFICULTY_STORAGE_KEY)).toBe('easy');
    });

    it('查看上次练习后修改难度，保留该错题上次的来源', async () => {
        mockGet(lastPractice);
        await render();

        await act(async () => session.setDifficulty('easy'));

        expect(session.difficulty).toBe('easy');
        expect(session.source).toBe('bankVariant');
    });

    it('没有错题 ID 时不读取上次练习', async () => {
        await render(null);
        expect(mocks.get).not.toHaveBeenCalledWith(expect.stringContaining('/api/practice/generate'));
    });

    it('按所选难度生成新题，并使用设置中的超时时间', async () => {
        mocks.post.mockResolvedValueOnce(generated);
        await render();

        await act(async () => session.setDifficulty('easy'));
        await act(async () => session.generateQuestion());

        expect(mocks.post).toHaveBeenCalledWith('/api/practice/generate',
            { errorItemId: 'item-1', language: expect.any(String), difficulty: 'easy', source: 'ai' },
            { timeout: 60000, recoverable: true });
        expect(session.question?.questionText).toBe('3 + 4 = ?');
        expect(session.generatedDifficulty).toBe('easy');
        expect(session.questionVersion).toBe(1);
        expect(session.loading).toBe(false);
    });

    it('选择真题库时按 bank 来源请求，并记住来源', async () => {
        mocks.post.mockResolvedValueOnce(generated);
        await render();

        await act(async () => session.setSource('bank'));
        await act(async () => session.generateQuestion());

        expect(mocks.post).toHaveBeenCalledWith('/api/practice/generate',
            { errorItemId: 'item-1', language: expect.any(String), difficulty: 'medium', source: 'bank' },
            { timeout: 60000, recoverable: true });
        expect(session.source).toBe('bank');
    });

    it('选择真题库变式时按 bankVariant 来源请求', async () => {
        mocks.post.mockResolvedValueOnce(generated);
        await render();

        await act(async () => session.setSource('bankVariant'));
        await act(async () => session.generateQuestion());

        expect(mocks.post).toHaveBeenCalledWith('/api/practice/generate',
            { errorItemId: 'item-1', language: expect.any(String), difficulty: 'medium', source: 'bankVariant' },
            { timeout: 60000, recoverable: true });
        expect(session.source).toBe('bankVariant');
    });

    it('生成失败时按错误码显示对应提示', async () => {
        mocks.post.mockRejectedValueOnce({ data: { message: 'AI_AUTH_ERROR: invalid key' } });
        await render();

        await act(async () => session.generateQuestion());

        const zh = translations.zh.errors.aiAuth;
        const en = translations.en.errors.aiAuth;
        expect([zh, en]).toContain(session.error);
    });

    it('答案与标准答案一致时本地直接判对，不调用 AI 判题', async () => {
        mocks.post.mockResolvedValueOnce(generated);
        await render();
        await act(async () => session.generateQuestion());

        await act(async () => session.setUserAnswer(' 7 '));
        await act(async () => session.submitAnswer());

        expect(mocks.post).toHaveBeenCalledTimes(1);
        expect(session.isCorrect).toBe(true);
        expect(session.suggestedResult).toBe('correct');
        expect(session.showAnswer).toBe(true);
    });

    it.each(['证明两底角相等', '说明理由并写出过程', 'Prove the two angles are equal.', 'Show that the angles are equal.'])('需要论证的题目不会因结论相同而跳过 AI：%s', async questionText => {
        mocks.post.mockResolvedValueOnce({ ...generated, questionText, answerText: '两角相等' })
            .mockResolvedValueOnce({ correct: false, reason: '缺少论证过程' });
        await render();
        await act(async () => session.generateQuestion());
        await act(async () => session.setUserAnswer('两角相等'));
        await act(async () => session.submitAnswer());
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/grade',
            { errorItemId: 'item-1', userAnswer: '两角相等', language: expect.any(String) },
            { timeout: 60000, recoverable: true });
        expect(session.isCorrect).toBe(false);
        expect(session.gradeReason).toBe('缺少论证过程');
        expect(session.suggestedResult).toBe('wrong');
    });

    it('答案不一致时交给 AI 判题并显示判定依据', async () => {
        mocks.post.mockResolvedValueOnce(generated).mockResolvedValueOnce({ correct: false, reason: '计算错误' });
        await render();
        await act(async () => session.generateQuestion());

        await act(async () => session.setUserAnswer('8'));
        await act(async () => session.submitAnswer());

        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/grade',
            { errorItemId: 'item-1', userAnswer: '8', language: expect.any(String) },
            { timeout: 60000, recoverable: true });
        expect(session.isCorrect).toBe(false);
        expect(session.gradeReason).toBe('计算错误');
        expect(session.suggestedResult).toBe('wrong');
    });

    it('AI 判题失败时不给出建议结果，由用户自己选择', async () => {
        mocks.post.mockResolvedValueOnce(generated).mockRejectedValueOnce(new Error('timeout'));
        await render();
        await act(async () => session.generateQuestion());

        await act(async () => session.setUserAnswer('8'));
        await act(async () => session.submitAnswer());

        expect(session.gradeFailed).toBe(true);
        expect(session.suggestedResult).toBeNull();
        expect(session.showAnswer).toBe(true);
    });

    it('不作答直接看答案，重新生成后清空作答状态', async () => {
        mocks.post.mockResolvedValue(generated);
        await render();
        await act(async () => session.generateQuestion());

        await act(async () => session.revealAnswer());
        expect(session.isSubmitted).toBe(true);
        expect(session.showAnswer).toBe(true);
        expect(session.suggestedResult).toBeNull();

        await act(async () => session.generateQuestion());
        expect(session.isSubmitted).toBe(false);
        expect(session.showAnswer).toBe(false);
        expect(session.questionVersion).toBe(2);
    });
});
