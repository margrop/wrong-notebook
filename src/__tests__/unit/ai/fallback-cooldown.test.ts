import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    mockGetAppConfig: vi.fn(),
    mockGetActiveOpenAIConfig: vi.fn(),
    mockResolveConfig: vi.fn(),
    mockRecord: vi.fn(),
    openaiAnalyzeText: vi.fn(),
    geminiAnalyzeText: vi.fn(),
}));

vi.mock('@/lib/config', () => ({
    getAppConfig: mocks.mockGetAppConfig,
    getActiveOpenAIConfig: mocks.mockGetActiveOpenAIConfig,
}));
vi.mock('@/lib/ai/account-provider', () => ({
    getAiAccountProvider: () => ({
        resolveConfig: mocks.mockResolveConfig,
        record: mocks.mockRecord,
    }),
}));
vi.mock('@/lib/ai/concurrency', () => ({
    limitModelConcurrency: <T,>(service: T) => service,
}));
vi.mock('@/lib/ai/openai-provider', () => ({
    OpenAIProvider: class {
        observeCompletions() {}
        analyzeText(...args: unknown[]) {
            return mocks.openaiAnalyzeText(...args);
        }
    },
}));
vi.mock('@/lib/ai/gemini-provider', () => ({
    GeminiProvider: class {
        observeCompletions() {}
        analyzeText(...args: unknown[]) {
            return mocks.geminiAnalyzeText(...args);
        }
    },
}));

import { getAIService, isFallbackError, resetFallbackCooldowns } from '@/lib/ai';

describe('AI fallback for 5xx/network errors and cooldown circuit breaker (#243)', () => {
    const originalCooldownEnv = process.env.AI_FALLBACK_COOLDOWN_MS;

    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-12T00:00:00Z'));
        resetFallbackCooldowns();
        process.env.AI_FALLBACK_COOLDOWN_MS = '30000';
        mocks.mockResolveConfig.mockResolvedValue(null);
        mocks.mockRecord.mockResolvedValue(undefined);
        mocks.mockGetActiveOpenAIConfig.mockReturnValue({ name: 'primary', apiKey: 'k', baseUrl: 'https://api.example.com', model: 'gpt-4o' });
        mocks.mockGetAppConfig.mockReturnValue({
            aiProvider: 'openai',
            openai: { instances: [{ id: '1', name: 'primary', apiKey: 'k', baseUrl: 'https://api.example.com', model: 'gpt-4o' }], activeInstanceId: '1' },
            gemini: { apiKey: 'g', model: 'gemini-2.5-flash' },
            routing: { vision: '', text: 'openai', fallback: 'gemini' },
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        if (originalCooldownEnv === undefined) delete process.env.AI_FALLBACK_COOLDOWN_MS;
        else process.env.AI_FALLBACK_COOLDOWN_MS = originalCooldownEnv;
    });

    it('将 AI_SERVICE_UNAVAILABLE 和 AI_CONNECTION_FAILED 识别为可降级错误', () => {
        expect(isFallbackError(new Error('AI_SERVICE_UNAVAILABLE: upstream 503'))).toBe(true);
        expect(isFallbackError(new Error('AI_CONNECTION_FAILED: ECONNRESET'))).toBe(true);
        expect(isFallbackError(new Error('AI_INVALID_JSON: malformed'))).toBe(false);
    });

    it('主渠道返回 5xx 时降级到备用渠道，并在冷却窗口内直接跳过主渠道', async () => {
        mocks.openaiAnalyzeText.mockRejectedValueOnce(new Error('AI_SERVICE_UNAVAILABLE: 503'));
        mocks.geminiAnalyzeText.mockResolvedValue({ questionText: 'from-fallback' });

        const service = await getAIService({ userId: 'u1', kind: 'analyze' });

        const first = await service.analyzeText('q1');
        expect(first).toEqual({ questionText: 'from-fallback' });
        expect(mocks.openaiAnalyzeText).toHaveBeenCalledTimes(1);
        expect(mocks.geminiAnalyzeText).toHaveBeenCalledTimes(1);

        // 冷却窗口内第二次请求直接走备用渠道，不再请求已熔断主渠道
        const second = await service.analyzeText('q2');
        expect(second).toEqual({ questionText: 'from-fallback' });
        expect(mocks.openaiAnalyzeText).toHaveBeenCalledTimes(1);
        expect(mocks.geminiAnalyzeText).toHaveBeenCalledTimes(2);

        // 冷却期结束后恢复尝试主渠道
        vi.advanceTimersByTime(31_000);
        mocks.openaiAnalyzeText.mockResolvedValueOnce({ questionText: 'primary-recovered' });
        const third = await service.analyzeText('q3');
        expect(third).toEqual({ questionText: 'primary-recovered' });
        expect(mocks.openaiAnalyzeText).toHaveBeenCalledTimes(2);
    });

    it('主渠道连接失败时自动降级到备用渠道', async () => {
        mocks.openaiAnalyzeText.mockRejectedValueOnce(new Error('AI_CONNECTION_FAILED: fetch failed'));
        mocks.geminiAnalyzeText.mockResolvedValueOnce({ questionText: 'fallback-ok' });

        const service = await getAIService({ userId: 'u1', kind: 'analyze' });
        const result = await service.analyzeText('q1');

        expect(result).toEqual({ questionText: 'fallback-ok' });
        expect(mocks.geminiAnalyzeText).toHaveBeenCalledTimes(1);
    });
});
