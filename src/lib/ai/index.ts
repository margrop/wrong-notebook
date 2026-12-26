import "server-only";

import { AIService } from "./types";
import { GeminiProvider } from "./gemini-provider";
import { OpenAIProvider } from "./openai-provider";
import { OpenAIResponsesProvider } from "./openai-responses-provider";
import { AzureOpenAIProvider } from "./azure-provider";
import { AnthropicProvider } from "./anthropic-provider";
import { MiniMaxCodeProvider } from "./minimax-code-provider";
import { isVendorProvider, VENDOR_PRESETS } from "./vendor-presets";
import { createVendorProvider } from "./vendor-provider";
import { limitModelConcurrency, type ConcurrencyScheduleOptions } from "./concurrency";
import { resolveProviderAssignment, routeRole } from "./routing";
import type { AiRouteRole } from "./routing";
import type { AiProviderId, AppConfig } from "../config/types";
import type { CompletionObserver } from "./completion";
import type { AiCallKind, AiCallScope } from "./usage";
import { resolveEffectiveThinkingLevel, type ThinkingLevel } from "./thinking-level";
import type { AiAccountProvider, AiProviderOverride } from "./account";
import { getAiAccountProvider } from "./account-provider";
import { isMeteredAiUsageKind, isRefundableUpstreamError, refundDailyAiUsage } from './daily-limit';

export * from "./types";
export type { LLMClient, CompletionRequest, CompletionTask, CompletionImage } from "./llm-client";
export { createAIService, createDomainServices, FigureService, QuestionService, GradingService, VisualAidService, ContentProcessingService } from "./services";
export type { AiCallKind, AiCallScope } from "./usage";
export type { AiRouteRole } from "./routing";

import { getAppConfig, getActiveOpenAIConfig } from "../config";
import { createLogger } from "../logger";

const logger = createLogger('ai');

function scheduleOptionsFor(scope: AiCallScope): ConcurrencyScheduleOptions {
    return {
        userId: scope.userId,
        priority: scope.kind === 'mastery' ? 'background' : 'interactive',
    };
}


/** 并发限制的分组键：同一渠道、地址和模型共用一组名额 */
function concurrencyKey(provider: string, baseUrl: string | undefined, model: string | undefined): string {
    return [provider, baseUrl || '', model || ''].join('|');
}

/** 支持补全用量观察与传输层并发限流的 AI 服务 */
type ObservableAIService = AIService & {
    observeCompletions(observer: CompletionObserver | undefined): void;
    setConcurrencyLimit?: (key: string, options?: ConcurrencyScheduleOptions) => void;
};

/** 优先将并发限流下沉到传输层 complete()，兼容未实现 setConcurrencyLimit 的外部或测试 mock */
function applyConcurrencyLimit(service: ObservableAIService, key: string, options: ConcurrencyScheduleOptions): AIService {
    if (typeof service.setConcurrencyLimit === 'function') {
        service.setConcurrencyLimit(key, options);
        return service;
    }
    return limitModelConcurrency(service, key, options);
}

/** 一个已创建好的渠道服务 */
interface ChannelService {
    service: ObservableAIService;
    key: string;
    provider: string;
}

/** 主渠道失败后可以改用备用渠道的错误：额度用完、凭据失效、无权限、模型不存在、图片不被支持、上游 5xx/过载与网络连接异常 */
export const FALLBACK_ERROR_CODES = [
    'AI_QUOTA_EXCEEDED',
    'AI_AUTH_ERROR',
    'AI_PERMISSION_DENIED',
    'AI_NOT_FOUND',
    'AI_IMAGE_NOT_SUPPORTED',
    'AI_SERVICE_UNAVAILABLE',
    'AI_CONNECTION_FAILED',
] as const;

const DEFAULT_FALLBACK_COOLDOWN_MS = 45_000;
const primaryCooldownUntil = new Map<string, number>();

function getFallbackCooldownMs(): number {
    const raw = process.env.AI_FALLBACK_COOLDOWN_MS;
    if (raw !== undefined) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return DEFAULT_FALLBACK_COOLDOWN_MS;
}

function cooldownKey(role: AiRouteRole, provider: AiProviderId, modelOverride?: string): string {
    return modelOverride ? `${role}:${provider}:${modelOverride}` : `${role}:${provider}`;
}

function isPrimaryInCooldown(role: AiRouteRole, provider: AiProviderId, modelOverride?: string, now = Date.now()): boolean {
    const key = cooldownKey(role, provider, modelOverride);
    const until = primaryCooldownUntil.get(key);
    if (until === undefined) return false;
    if (now >= until) {
        primaryCooldownUntil.delete(key);
        return false;
    }
    return true;
}

function markPrimaryCooldown(role: AiRouteRole, provider: AiProviderId, modelOverride?: string, now = Date.now()): void {
    const ms = getFallbackCooldownMs();
    if (ms <= 0) return;
    primaryCooldownUntil.set(cooldownKey(role, provider, modelOverride), now + ms);
}

/** 重置主渠道熔断冷却状态（供测试使用） */
export function resetFallbackCooldowns(): void {
    primaryCooldownUntil.clear();
}

/**
 * 为某个用户的某项操作取得 AI 服务：AI 账户实现可为该用户指定单独的 AI 配置（默认使用全站配置），
 * 每次补全的 token 用量交给 AI 账户实现记录；所有调用受同一模型的并发上限约束。
 * 未指定单独配置时按渠道分工选择识别/文本渠道与模型，主渠道额度用完或凭据失效时改用备用渠道。
 */

/** 当最终 AI 调用（含备用渠道降级后）仍因上游 5xx/超时失败时，自动退还本次预占的每日额度 */
function wrapWithUpstreamQuotaRefund(service: AIService, scope: AiCallScope): AIService {
    if (!scope.userId || !isMeteredAiUsageKind(scope.kind)) return service;
    const usageKind = scope.kind;
    return new Proxy(service, {
        get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);
            if (typeof value !== 'function' || prop === 'constructor') return value;
            return async (...args: unknown[]) => {
                try {
                    return await Promise.resolve(value.apply(target, args));
                } catch (error) {
                    if (isRefundableUpstreamError(error)) {
                        void refundDailyAiUsage(scope.userId, usageKind);
                    }
                    throw error;
                }
            };
        },
    });
}

export async function getAIService(scope: AiCallScope): Promise<AIService> {
    const account = getAiAccountProvider();
    const override = await account.resolveConfig(scope);
    if (override) {
        const { service, key, provider } = createOverrideService(override);
        observe(service, account, scope, provider);
        return wrapWithUpstreamQuotaRefund(applyConcurrencyLimit(service, key, scheduleOptionsFor(scope)), scope);
    }
    const config = getAppConfig();
    const vision = resolveProviderAssignment(config, 'vision');
    const text = resolveProviderAssignment(config, 'text');
    // 没有分工（渠道和模型都相同）也没有备用渠道时直接用默认渠道，与旧行为一致（构造失败立即可见）
    if (
        vision.primary === text.primary
        && vision.primaryModel === text.primaryModel
        && !vision.fallback
        && !text.fallback
    ) {
        const created = createProviderService(vision.primary, vision.primaryModel, scope.kind);
        observe(created.service, account, scope, created.provider);
        return wrapWithUpstreamQuotaRefund(applyConcurrencyLimit(created.service, created.key, scheduleOptionsFor(scope)), scope);
    }
    return wrapWithUpstreamQuotaRefund(createRoutedService(account, scope, config), scope);
}

/**
 * 按渠道分工分派调用：每个方法按「图片识别 / 文本分析」选择渠道与模型，
 * 主渠道返回额度不足、凭据失效等错误时改用备用渠道重试一次。
 * 渠道实例按需创建并缓存，同一模型仍受并发上限约束；用量记在实际使用的渠道名下。
 */
function createRoutedService(account: AiAccountProvider, scope: AiCallScope, config: AppConfig): AIService {
    const channels = new Map<string, AIService>();

    /** 取得某渠道（及可选模型覆盖）的服务；首次使用时创建、挂上用量记录并按并发上限包装 */
    function channel(providerId: AiProviderId, modelOverride?: string): AIService {
        const cacheKey = `${providerId}:${modelOverride ?? ''}`;
        const cached = channels.get(cacheKey);
        if (cached) return cached;
        const created = createProviderService(providerId, modelOverride, scope.kind);
        observe(created.service, account, scope, created.provider);
        const limited = applyConcurrencyLimit(created.service, created.key, scheduleOptionsFor(scope));
        channels.set(cacheKey, limited);
        return limited;
    }

    async function dispatch(method: string, args: unknown[]): Promise<unknown> {
        const role = methodRole(method, args);
        const assignment = resolveProviderAssignment(config, role);
        if (assignment.fallback && isPrimaryInCooldown(role, assignment.primary, assignment.primaryModel)) {
            logger.info(
                {
                    userId: scope.userId,
                    kind: scope.kind,
                    method,
                    skipped: assignment.primary,
                    skippedModel: assignment.primaryModel,
                    to: assignment.fallback,
                    toModel: assignment.fallbackModel,
                },
                'AI primary channel in cooldown, routing directly to fallback',
            );
            return callMethod(channel(assignment.fallback, assignment.fallbackModel), method, args);
        }
        try {
            return await callMethod(channel(assignment.primary, assignment.primaryModel), method, args);
        } catch (error) {
            if (!assignment.fallback || !isFallbackError(error)) throw error;
            markPrimaryCooldown(role, assignment.primary, assignment.primaryModel);
            logger.warn(
                {
                    error,
                    userId: scope.userId,
                    kind: scope.kind,
                    method,
                    from: assignment.primary,
                    fromModel: assignment.primaryModel,
                    to: assignment.fallback,
                    toModel: assignment.fallbackModel,
                },
                'AI channel failed, trying fallback channel',
            );
            return callMethod(channel(assignment.fallback, assignment.fallbackModel), method, args);
        }
    }

    return new Proxy({} as AIService, {
        get(_target, prop) {
            if (typeof prop !== 'string' || prop === 'constructor' || prop === 'then') return undefined;
            return (...args: unknown[]) => dispatch(prop, args);
        },
    });
}

/** 每次补全结束后把用量交给 AI 账户实现；失败只记日志，不影响调用 */
function observe(service: ObservableAIService, account: AiAccountProvider, scope: AiCallScope, provider: string): void {
    service.observeCompletions((event) => account.record(scope, provider, event).catch((error: unknown) => {
        logger.error({ error, userId: scope.userId, kind: scope.kind }, 'AI account failed to record completion');
    }));
}

function callMethod(service: AIService, method: string, args: unknown[]): Promise<unknown> {
    const fn = (service as unknown as Record<string, unknown>)[method];
    if (typeof fn !== 'function') throw new Error(`AI_UNKNOWN_ERROR: unsupported method ${method}`);
    return (fn as (...params: unknown[]) => Promise<unknown>).apply(service, args);
}

/** 本次方法调用是否走图片输入：决定使用识别渠道还是文本渠道 */
function methodRole(method: string, args: unknown[]): AiRouteRole {
    if (method === 'analyzeImage' || method === 'generateFigureSvg') return 'vision';
    if (method === 'splitQuestions') {
        const input = args[0] as { kind?: string } | undefined;
        return input?.kind === 'image' ? 'vision' : 'text';
    }
    // reanswerQuestion 的第 4 个参数是图片
    if (method === 'reanswerQuestion') return args[3] ? 'vision' : 'text';
    // gradeExamAnswer 的输入带 imageBase64 时按识别渠道，纯文字批改按文本渠道
    if (method === 'gradeExamAnswer') {
        const input = args[0] as { imageBase64?: unknown } | undefined;
        return input?.imageBase64 ? 'vision' : 'text';
    }
    return routeRole(method);
}

export function isFallbackError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return FALLBACK_ERROR_CODES.some((code) => message.includes(code));
}

/** 用户单独指定的兼容配置；并发分组不含 API Key，不同用户共用同一模型的名额 */
function createOverrideService(override: AiProviderOverride): ChannelService {
    const { provider, protocol = 'openai', baseUrl, apiKey, model } = override;
    let service: ObservableAIService;
    if (protocol === 'anthropic') {
        service = new AnthropicProvider({ apiKey, baseUrl, model }, override.fetch);
    } else if (protocol === 'openai-responses') {
        service = new OpenAIResponsesProvider({ apiKey, baseUrl, model }, override.fetch);
    } else {
        service = new OpenAIProvider({ apiKey, baseUrl, model }, override.fetch);
    }
    return {
        service,
        key: concurrencyKey(provider, baseUrl, model),
        provider,
    };
}

function createProviderService(provider: AiProviderId, modelOverride: string | undefined, kind: AiCallKind): ChannelService {
    // Always get fresh config
    const config = getAppConfig();
    const resolveThinking = (targetProvider: AiProviderId, model: string | undefined, channelLevel: ThinkingLevel | undefined) =>
        resolveEffectiveThinkingLevel({
            provider: targetProvider,
            model: model || '',
            kind,
            channelLevel,
            policy: config.thinking,
        });

    if (provider === "openai") {
        const activeConfig = getActiveOpenAIConfig();
        const effectiveModel = modelOverride || activeConfig?.model;
        const thinkingLevel = resolveThinking(provider, effectiveModel, activeConfig?.thinkingLevel);
        const effectiveConfig = activeConfig ? { ...activeConfig, model: effectiveModel, thinkingLevel } : activeConfig;
        logger.info({ activeInstance: activeConfig?.name, model: effectiveConfig?.model, thinkingLevel }, 'Using OpenAI Provider');
        return { service: new OpenAIProvider(effectiveConfig), key: concurrencyKey(provider, effectiveConfig?.baseUrl, effectiveConfig?.model), provider };
    } else if (provider === "azure") {
        const effectiveModel = modelOverride || config.azure?.deploymentName || config.azure?.model;
        const thinkingLevel = resolveThinking(provider, effectiveModel, config.azure?.thinkingLevel);
        const effectiveConfig = {
            ...config.azure,
            ...(modelOverride ? { deploymentName: modelOverride, model: modelOverride } : {}),
            thinkingLevel,
        };
        logger.info({ deployment: effectiveConfig?.deploymentName, thinkingLevel }, 'Using Azure OpenAI Provider');
        return { service: new AzureOpenAIProvider(effectiveConfig), key: concurrencyKey(provider, effectiveConfig?.endpoint, effectiveConfig?.deploymentName), provider };
    } else if (provider === "anthropic") {
        const effectiveModel = modelOverride || config.anthropic?.model;
        const thinkingLevel = resolveThinking(provider, effectiveModel, config.anthropic?.thinkingLevel);
        const effectiveConfig = { ...config.anthropic, ...(modelOverride ? { model: modelOverride } : {}), thinkingLevel };
        logger.info({ model: effectiveConfig?.model, thinkingLevel }, 'Using Anthropic Provider');
        return { service: new AnthropicProvider(effectiveConfig), key: concurrencyKey(provider, effectiveConfig?.baseUrl, effectiveConfig?.model), provider };
    } else if (provider === "minimax-code") {
        const effectiveModel = modelOverride || config.minimaxCode?.model;
        const thinkingLevel = resolveThinking(provider, effectiveModel, config.minimaxCode?.thinkingLevel);
        const effectiveConfig = { ...config.minimaxCode, ...(modelOverride ? { model: modelOverride } : {}), thinkingLevel };
        logger.info({ model: effectiveConfig?.model, thinkingLevel }, 'Using MiniMax Code OAuth Provider');
        return { service: new MiniMaxCodeProvider(effectiveConfig), key: concurrencyKey(provider, undefined, effectiveConfig?.model), provider };
    } else if (provider === "minimax-code-global") {
        const effectiveModel = modelOverride || config.minimaxCodeGlobal?.model;
        const thinkingLevel = resolveThinking(provider, effectiveModel, config.minimaxCodeGlobal?.thinkingLevel);
        const effectiveConfig = { ...config.minimaxCodeGlobal, ...(modelOverride ? { model: modelOverride } : {}), thinkingLevel };
        logger.info({ model: effectiveConfig?.model, thinkingLevel }, 'Using MiniMax Code OAuth (international) Provider');
        return { service: new MiniMaxCodeProvider(effectiveConfig, 'global'), key: concurrencyKey(provider, undefined, effectiveConfig?.model), provider };
    } else if (provider === "gemini") {
        const effectiveModel = modelOverride || config.gemini?.model;
        const thinkingLevel = resolveThinking(provider, effectiveModel, config.gemini?.thinkingLevel);
        const effectiveConfig = { ...config.gemini, ...(modelOverride ? { model: modelOverride } : {}), thinkingLevel };
        logger.info({ model: effectiveConfig?.model, thinkingLevel }, 'Using Gemini Provider');
        return { service: new GeminiProvider(effectiveConfig), key: concurrencyKey(provider, effectiveConfig?.baseUrl, effectiveConfig?.model), provider };
    } else {
        // 按预设选择兼容协议；未知取值回退到默认的 MiniMax
        const vendor = isVendorProvider(provider) ? provider : 'minimax';
        const effectiveModel = modelOverride || config[vendor]?.model || VENDOR_PRESETS[vendor].model;
        const thinkingLevel = resolveThinking(vendor, effectiveModel, config[vendor]?.thinkingLevel);
        const vendorSettings = { ...config[vendor], ...(modelOverride ? { model: modelOverride } : {}), thinkingLevel };
        const { service, config: vendorConfig } = createVendorProvider(vendor, vendorSettings);
        logger.info({ vendor: VENDOR_PRESETS[vendor].name, model: vendorConfig.model, thinkingLevel }, 'Using vendor provider (OpenAI compatible)');
        return { service, key: concurrencyKey(vendor, vendorConfig.baseUrl, vendorConfig.model), provider: vendor };
    }
}
