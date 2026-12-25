import "server-only";

import type { AIService } from './types';
import { createLogger } from '../logger';
import { parseErrorCode } from './error-classification';
import type { CompletionObserver, CompletionResult } from './completion';
import { completionErrorCode } from './completion';
import { runWithModelConcurrency, type ConcurrencyScheduleOptions } from './concurrency';
import { aiCallDeadlineMs, type CompletionRequest, type LLMClient } from './llm-client';
import { createAIService, createDomainServices, type AIDomainServices } from './services';

export { AI_CALL_DEADLINE_MS, VERCEL_AI_CALL_DEADLINE_MS, aiCallDeadlineMs } from './llm-client';
export type { CompletionImage, CompletionTask, CompletionRequest, LLMClient } from './llm-client';
export { MIN_FIGURE_REDRAW_MS } from './services';

const logger = createLogger('ai:base');

/**
 * AI 提供商公共传输层基类：实现纯粹的 LLMClient 传输职责（超时中止、传输级模型并发限流、补全用量观察与错误归类）。
 * 具体领域业务由 services/ 下各独立 Service 通过组合方式承载；基类仅保留向领域 Service 的薄委托，兼容既有子类与调用方。
 */
export abstract class BaseAIProvider implements LLMClient, AIService {
    protected abstract readonly providerName: string;
    /** 发送一次补全，返回正文及 token 用量、实际模型和请求 ID */
    protected abstract complete(request: CompletionRequest): Promise<CompletionResult>;
    /** 可选流式补全：逐步通过 onDelta 推送文本片段，结束时返回完整文本与 token 用量 */
    protected completeStream?(request: CompletionRequest, onDelta: (chunk: string) => void): Promise<CompletionResult>;
    /** 配置的模型名，服务商未返回实际模型时用于记录 */
    protected abstract readonly configuredModel: string;

    private completionObserver?: CompletionObserver;
    private concurrency?: { key: string; options?: ConcurrencyScheduleOptions };
    private domainServicesCache?: AIDomainServices;
    private aiServiceCache?: AIService;

    private get domains(): AIDomainServices {
        if (!this.domainServicesCache) {
            this.domainServicesCache = createDomainServices(this);
        }
        return this.domainServicesCache;
    }

    private get facade(): AIService {
        if (!this.aiServiceCache) {
            this.aiServiceCache = createAIService(this, this.domains);
        }
        return this.aiServiceCache;
    }

    getProviderName(): string {
        return this.providerName;
    }

    /** 设置补全观察者：每次补全结束（成功或失败）后收到一条记录 */
    observeCompletions(observer: CompletionObserver | undefined): void {
        this.completionObserver = observer;
    }

    /** 配置传输层模型并发限流：仅在底层 complete() 执行期间占用并发槽位，非 AI 阶段不占槽位 */
    setConcurrencyLimit(key: string, options?: ConcurrencyScheduleOptions): void {
        this.concurrency = { key, options };
    }

    /** 执行一次补全并通知观察者，返回正文；观察者出错只记日志，不影响调用结果 */
    async run(request: CompletionRequest): Promise<string> {
        const execute = async (): Promise<string> => {
            const startedAt = Date.now();
            try {
                const result = await this.completeBeforeDeadline(request);
                this.notifyCompletion({
                    task: request.task,
                    status: 'succeeded',
                    durationMs: Date.now() - startedAt,
                    usage: result.usage,
                    model: result.model || this.configuredModel,
                    requestId: result.requestId,
                });
                return result.text;
            } catch (error) {
                this.notifyCompletion({
                    task: request.task,
                    status: 'failed',
                    durationMs: Date.now() - startedAt,
                    model: this.configuredModel,
                    errorCode: completionErrorCode(error),
                });
                throw error;
            }
        };

        if (this.concurrency) {
            return runWithModelConcurrency(this.concurrency.key, execute, {
                ...this.concurrency.options,
                deadlineAt: request.deadlineAt,
                signal: request.signal,
            });
        }
        return execute();
    }

    /** 在总时限内完成补全；到期时中止请求按 AI_TIMEOUT_ERROR 失败，外部取消则中止并透传取消 */
    private async completeBeforeDeadline(request: CompletionRequest): Promise<CompletionResult> {
        const externalSignal = request.signal;
        if (externalSignal?.aborted) {
            throw new Error('AI_ABORTED', { cause: externalSignal.reason });
        }
        const deadlineMs = request.deadlineAt === undefined
            ? aiCallDeadlineMs()
            : Math.min(aiCallDeadlineMs(), request.deadlineAt - Date.now());
        if (deadlineMs <= 0) throw new Error('AI_TIMEOUT_ERROR');
        const controller = new AbortController();
        let timedOut = false;
        const onExternalAbort = () => controller.abort(externalSignal?.reason ?? new Error('AI_ABORTED'));
        externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error('AI_TIMEOUT_ERROR'));
        }, deadlineMs);
        try {
            const reqWithSignal: CompletionRequest = { ...request, signal: controller.signal };
            if (request.onDelta && typeof this.completeStream === 'function') {
                return await this.completeStream(reqWithSignal, request.onDelta);
            }
            const result = await this.complete(reqWithSignal);
            if (request.onDelta && result.text) {
                request.onDelta(result.text);
            }
            return result;
        } catch (error) {
            if (timedOut) {
                logger.warn({ provider: this.providerName, task: request.task, deadlineMs }, 'AI request exceeded deadline');
                throw new Error('AI_TIMEOUT_ERROR', { cause: error });
            }
            if (externalSignal?.aborted) {
                throw new Error('AI_ABORTED', { cause: error });
            }
            throw error;
        } finally {
            clearTimeout(timer);
            externalSignal?.removeEventListener('abort', onExternalAbort);
        }
    }

    private notifyCompletion(event: Parameters<CompletionObserver>[0]): void {
        const observer = this.completionObserver;
        if (!observer) return;
        try {
            Promise.resolve(observer(event)).catch((error: unknown) => {
                logger.error({ error, task: event.task }, 'AI completion observer failed');
            });
        } catch (error) {
            logger.error({ error, task: event.task }, 'AI completion observer failed');
        }
    }

    protected handleError(error: unknown): void {
        logger.error({ error }, 'AI provider error');
        if (error instanceof Error && error.message.startsWith('AI_RESPONSE_ERROR:')) {
            throw error;
        }
        const code = parseErrorCode(error);
        throw new Error(code, { cause: error });
    }

    normalizeError(error: unknown): never {
        this.handleError(error);
        throw error;
    }

    protected ensureValidFigureSvg(svg: string, deadlineAt?: number): Promise<string | null> {
        return this.domains.figure.ensureValidFigureSvg(svg, deadlineAt);
    }

    // ---- AIService 薄委托：全部转发至组合的领域 Service ----

    analyzeImage(...args: Parameters<AIService['analyzeImage']>) {
        return this.facade.analyzeImage(...args);
    }

    recognizeGrade(...args: Parameters<AIService['recognizeGrade']>) {
        return this.facade.recognizeGrade(...args);
    }

    generateSimilarQuestion(...args: Parameters<AIService['generateSimilarQuestion']>) {
        return this.facade.generateSimilarQuestion(...args);
    }

    reanswerQuestion(...args: Parameters<AIService['reanswerQuestion']>) {
        return this.facade.reanswerQuestion(...args);
    }

    suggestKnowledgeTags(...args: Parameters<AIService['suggestKnowledgeTags']>) {
        return this.facade.suggestKnowledgeTags(...args);
    }

    generateFigureSvg(...args: Parameters<AIService['generateFigureSvg']>) {
        return this.facade.generateFigureSvg(...args);
    }

    generateAnalysisFigure(...args: Parameters<AIService['generateAnalysisFigure']>) {
        return this.facade.generateAnalysisFigure(...args);
    }

    evaluateMastery(...args: Parameters<AIService['evaluateMastery']>) {
        return this.facade.evaluateMastery(...args);
    }

    gradeAnswer(...args: Parameters<AIService['gradeAnswer']>) {
        return this.facade.gradeAnswer(...args);
    }

    gradeExamAnswer(...args: Parameters<AIService['gradeExamAnswer']>) {
        return this.facade.gradeExamAnswer(...args);
    }

    analyzeForGeogebra(...args: Parameters<AIService['analyzeForGeogebra']>) {
        return this.facade.analyzeForGeogebra(...args);
    }

    generateSvgAnimation(...args: Parameters<AIService['generateSvgAnimation']>) {
        return this.facade.generateSvgAnimation(...args);
    }

    generateSvgNarration(...args: Parameters<AIService['generateSvgNarration']>) {
        return this.facade.generateSvgNarration(...args);
    }

    fixLatex(...args: Parameters<AIService['fixLatex']>) {
        return this.facade.fixLatex(...args);
    }

    splitQuestions(...args: Parameters<AIService['splitQuestions']>) {
        return this.facade.splitQuestions(...args);
    }

    fixQuestionText(...args: Parameters<AIService['fixQuestionText']>) {
        return this.facade.fixQuestionText(...args);
    }
}
