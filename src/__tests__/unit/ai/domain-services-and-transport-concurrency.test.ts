/**
 * Issue #258 验收测试：
 * 1. 领域 Service（GradingService / QuestionService / FigureService / VisualAidService / ContentProcessingService）
 *    可通过组合纯 LLMClient 独立测试，不依赖 BaseAIProvider 继承树。
 * 2. 模型并发限流下沉到传输层 complete()：数据库查询（prefetchSubjectTags）与 Sharp 图片处理（prepareFigureImage）
 *    等非 LLM 阶段不占用模型并发槽位。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    config: { aiConcurrencyLimit: 1, prompts: {}, figureReview: false } as Record<string, unknown>,
    prefetchSubjectTags: vi.fn(),
    prepareFigureImage: vi.fn(),
}));

vi.mock('@/lib/config', () => ({ getAppConfig: () => mocks.config }));
vi.mock('@/lib/logger', () => ({
    createLogger: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), box: vi.fn(), divider: vi.fn() })),
}));
vi.mock('@/lib/ai/tag-service', () => ({
    prefetchSubjectTags: (...args: unknown[]) => mocks.prefetchSubjectTags(...args),
}));
vi.mock('@/lib/ai/figure-image', () => ({
    prepareFigureImage: (...args: unknown[]) => mocks.prepareFigureImage(...args),
    renderFigureComparison: vi.fn().mockResolvedValue(null),
}));

import { BaseAIProvider } from '@/lib/ai/base-provider';
import type { CompletionRequest, LLMClient } from '@/lib/ai/llm-client';
import type { CompletionResult } from '@/lib/ai/completion';
import { getModelConcurrencyState } from '@/lib/ai/concurrency';
import { GRADE_SEMESTERS } from '@/lib/grade-options';
import {
    ContentProcessingService,
    FigureService,
    GradingService,
    QuestionService,
    VisualAidService,
    createAIService,
} from '@/lib/ai/services';

function createFakeClient(responder: (req: CompletionRequest) => Promise<string>): LLMClient {
    return {
        getProviderName: () => 'FakeLLM',
        run: vi.fn(responder),
        normalizeError: (error: unknown): never => { throw error; },
        observeCompletions: vi.fn(),
        setConcurrencyLimit: vi.fn(),
    };
}

function deferred<T = void>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((r) => { resolve = r; });
    return { promise, resolve };
}

class TransportTestProvider extends BaseAIProvider {
    protected readonly providerName = 'TransportTest';
    protected readonly configuredModel = 'test-model';
    constructor(private readonly completeImpl: (req: CompletionRequest) => Promise<CompletionResult>) {
        super();
    }
    protected complete(request: CompletionRequest): Promise<CompletionResult> {
        return this.completeImpl(request);
    }
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.config = { aiConcurrencyLimit: 1, prompts: {}, figureReview: false };
    mocks.prefetchSubjectTags.mockResolvedValue({ candidateTags: undefined });
    mocks.prepareFigureImage.mockResolvedValue({ base64: 'cG5n', mimeType: 'image/png', width: 100, height: 100, cropped: false });
});

describe('领域 Service 独立组合测试（不依赖 BaseAIProvider）', () => {
    it('GradingService 仅通过 LLMClient 即可独立完成判题', async () => {
        const client = createFakeClient(async () => '{"correct":true,"reason":"步骤与答案一致"}');
        const service = new GradingService(client);

        const result = await service.gradeAnswer({ questionText: '1+1=?', answerText: '2', userAnswer: '2' });

        expect(result).toEqual({ correct: true, reason: '步骤与答案一致' });
        expect(client.run).toHaveBeenCalledWith(expect.objectContaining({ task: 'grading' }));
    });

    it('VisualAidService 仅通过 LLMClient 即可独立完成 GeoGebra 分析', async () => {
        const client = createFakeClient(async () => '{"suitable":true,"commands":["A=(0,0)"],"description":"绘制原点"}');
        const service = new VisualAidService(client);

        const result = await service.analyzeForGeogebra('求原点坐标', '(0,0)', '原点即 (0,0)');

        expect(result).toEqual({ suitable: true, commands: ['A=(0,0)'], description: '绘制原点' });
        expect(client.run).toHaveBeenCalledWith(expect.objectContaining({ task: 'geogebra' }));
    });

    it('ContentProcessingService 仅通过 LLMClient 即可独立完成文本纠错', async () => {
        const client = createFakeClient(async () => JSON.stringify({ questions: [{ id: '1', text: '修正后的题目', uncertain: [] }] }));
        const service = new ContentProcessingService(client);

        const result = await service.fixQuestionText([{ id: '1', text: '原题' }]);

        expect(result).toEqual([{ id: '1', text: '修正后的题目', uncertain: [] }]);
        expect(client.run).toHaveBeenCalledWith(expect.objectContaining({ task: 'text-fix' }));
    });

    it('QuestionService 与 FigureService 通过 createAIService 组合提供完整 AIService 门面', async () => {
        const client = createFakeClient(async (req) => {
            if (req.task === 'recognize-grade') return JSON.stringify({ gradeSemester: GRADE_SEMESTERS[0] });
            if (req.task === 'figure') return '<has_figure>false</has_figure>';
            return '{}';
        });
        const ai = createAIService(client);

        expect(await ai.recognizeGrade('解一元一次方程 2x+1=5')).toBe(GRADE_SEMESTERS[0]);
        expect(await ai.generateFigureSvg('aW1n', 'image/png', '题目')).toEqual({
            hasFigure: false,
            figureSvg: null,
            figureImage: null,
        });
        expect(new QuestionService(client, new FigureService(client))).toBeDefined();
    });
});

describe('传输层模型并发限流粒度（非 LLM 阶段不占用并发槽位）', () => {
    it('analyzeImage 的数据库查标签与 Sharp 配图裁剪阶段均不占用模型并发槽位', async () => {
        const key = 'transport-granularity-key';
        const tagGate = deferred<{ candidateTags?: undefined }>();
        const sharpGate = deferred<{ base64: string; mimeType: string; width: number; height: number; cropped: boolean }>();
        const analyzeLlmGate = deferred<CompletionResult>();
        const figureLlmGate = deferred<CompletionResult>();

        const observedActive: Record<string, number> = {};

        mocks.prefetchSubjectTags.mockImplementation(async () => {
            observedActive.duringTagPrefetch = getModelConcurrencyState(key).active;
            return tagGate.promise;
        });

        mocks.prepareFigureImage.mockImplementation(async () => {
            observedActive.duringSharpPrepare = getModelConcurrencyState(key).active;
            return sharpGate.promise;
        });

        const provider = new TransportTestProvider(async (req) => {
            if (req.task === 'analyze') {
                observedActive.duringAnalyzeLlm = getModelConcurrencyState(key).active;
                return analyzeLlmGate.promise;
            }
            observedActive.duringFigureLlm = getModelConcurrencyState(key).active;
            return figureLlmGate.promise;
        });
        provider.setConcurrencyLimit(key);

        const analyzePromise = provider.analyzeImage('aW1hZ2U=', 'image/jpeg', 'zh', null, 'math');

        // 阶段 1：正在查数据库标签，未进入 LLM，并发槽位应为 0
        await new Promise((r) => setTimeout(r, 0));
        expect(observedActive.duringTagPrefetch).toBe(0);
        expect(getModelConcurrencyState(key)).toEqual({ active: 0, waiting: 0 });

        // 放行查标签 → 进入第 1 次 LLM 调用（analyze），占用 1 个槽位
        tagGate.resolve({ candidateTags: undefined });
        await new Promise((r) => setTimeout(r, 0));
        expect(observedActive.duringAnalyzeLlm).toBe(1);
        expect(getModelConcurrencyState(key)).toEqual({ active: 1, waiting: 0 });

        // 放行第 1 次 LLM 调用（返回带配图的题目）→ 进入 Sharp 裁剪阶段，槽位已释放为 0
        analyzeLlmGate.resolve({
            text: '<question_text>如图求角</question_text><answer_text>60度</answer_text><analysis>略</analysis><subject>数学</subject><knowledge_points>几何</knowledge_points><has_figure>true</has_figure><figure_box>0.1,0.1,0.5,0.5</figure_box>',
        });
        await new Promise((r) => setTimeout(r, 10));
        expect(observedActive.duringSharpPrepare).toBe(0);
        expect(getModelConcurrencyState(key)).toEqual({ active: 0, waiting: 0 });

        // 放行 Sharp 裁剪 → 进入第 2 次 LLM 调用（figure），再次占用 1 个槽位
        sharpGate.resolve({ base64: 'Y3JvcHBlZA==', mimeType: 'image/png', width: 200, height: 200, cropped: true });
        await new Promise((r) => setTimeout(r, 10));
        expect(observedActive.duringFigureLlm).toBe(1);
        expect(getModelConcurrencyState(key)).toEqual({ active: 1, waiting: 0 });

        // 放行第 2 次 LLM 调用 → 全部完成，槽位归零
        figureLlmGate.resolve({ text: '<has_figure>true</has_figure><figure_svg><svg xmlns="http://www.w3.org/2000/svg"></svg></figure_svg>' });
        const result = await analyzePromise;
        expect(result.hasFigure).toBe(true);
        expect(getModelConcurrencyState(key)).toEqual({ active: 0, waiting: 0 });
    });
});
