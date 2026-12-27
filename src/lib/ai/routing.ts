/**
 * 渠道分工：把每次 AI 调用归到「图片识别」或「文本分析」两类，并为每类选出主渠道、模型与备用渠道。
 * 本文件不依赖 Node 模块，设置界面也会引用。
 */
import type { AiProviderId, AppConfig } from '../config/types';
import { getVendorName, hasDefaultApiKey, isVendorProvider, VENDOR_PRESETS, VENDOR_PROVIDER_IDS } from './vendor-presets';
import type { VendorPreset } from './vendor-presets';

/** 全部内置渠道列表，顺序与设置页的下拉一致 */
export const AI_PROVIDER_IDS = [
    ...VENDOR_PROVIDER_IDS,
    'minimax-code',
    'minimax-code-global',
    'anthropic',
    'azure',
    'openai',
    'gemini',
] as const satisfies readonly AiProviderId[];

export type AiProviderGroupId = 'quickStart' | 'domestic' | 'international' | 'custom';

/** 设置页渠道下拉的 4 个分组；覆盖全部 AI_PROVIDER_IDS */
export const AI_PROVIDER_GROUPS: readonly { id: AiProviderGroupId; providers: readonly AiProviderId[] }[] = [
    {
        id: 'quickStart',
        providers: ['minimax-code', 'minimax-code-global', 'volcengine-free', 'siliconflow', 'siliconflow-global'],
    },
    {
        id: 'domestic',
        providers: ['deepseek', 'qwen', 'glm', 'kimi', 'minimax', 'volcengine', 'volcengine-agent', 'volcengine-coding', 'hunyuan', 'qianfan', 'stepfun', 'mimo'],
    },
    {
        id: 'international',
        providers: ['gemini', 'anthropic', 'azure', 'xai'],
    },
    {
        id: 'custom',
        providers: ['openai', 'openai-responses', 'openrouter', 'trustedrouter', 'ollama'],
    },
] as const;


/** 走图片输入的调用：识别、配图重绘、图片分题、带图重新解题 */
const VISION_TASKS: Record<string, true> = { analyze: true, figure: true, reanswer: true, split: true };

export type AiRouteRole = 'vision' | 'text';

/** 本次调用属于图片识别还是文本分析；overrides 用于调用方已知是否随请求带图 */
export function routeRole(task: string, overrides?: { hasImage?: boolean }): AiRouteRole {
    const hasImage = overrides?.hasImage ?? VISION_TASKS[task] === true;
    return hasImage ? 'vision' : 'text';
}

/** 渠道的显示名称 */
export function aiProviderName(provider: AiProviderId, language: string): string {
    if (provider === 'minimax-code') return 'MiniMax Code OAuth';
    if (provider === 'minimax-code-global') return language === 'zh' ? 'MiniMax Code OAuth（国际版）' : 'MiniMax Code OAuth (international)';
    if (isVendorProvider(provider)) return getVendorName(provider, language);
    const names: Record<string, string> = {
        anthropic: 'Anthropic / Compatible',
        azure: 'Azure OpenAI',
        openai: 'OpenAI / Compatible',
        gemini: 'Google Gemini',
    };
    return names[provider] ?? provider;
}

/** 某渠道当前配置的默认模型名（用于设置页占位提示与预览） */
export function getProviderDefaultModel(config: AppConfig, provider: AiProviderId): string | undefined {
    if (provider === 'openai') {
        const active = config.openai?.instances?.find((instance) => instance.id === config.openai?.activeInstanceId);
        return active?.model?.trim() || undefined;
    }
    if (provider === 'azure') {
        return config.azure?.deploymentName?.trim() || config.azure?.model?.trim() || undefined;
    }
    if (provider === 'minimax-code') {
        return config.minimaxCode?.model?.trim() || undefined;
    }
    if (provider === 'minimax-code-global') {
        return config.minimaxCodeGlobal?.model?.trim() || undefined;
    }
    if (provider === 'gemini') {
        return config.gemini?.model?.trim() || undefined;
    }
    if (provider === 'anthropic') {
        return config.anthropic?.model?.trim() || undefined;
    }
    if (isVendorProvider(provider)) {
        return config[provider]?.model?.trim() || VENDOR_PRESETS[provider].model;
    }
    return undefined;
}

/** 获取某渠道用于拉取模型列表的连接凭据；不支持拉取的渠道（Azure、MiniMax Code）返回 null */
export function getProviderModelFetchInfo(
    config: AppConfig,
    provider: AiProviderId,
): { apiKey?: string; baseUrl?: string } | null {
    if (provider === 'azure' || provider === 'minimax-code' || provider === 'minimax-code-global') {
        return null;
    }
    if (provider === 'openai') {
        const active = config.openai?.instances?.find((instance) => instance.id === config.openai?.activeInstanceId);
        return { apiKey: active?.apiKey?.trim() || undefined, baseUrl: active?.baseUrl?.trim() || undefined };
    }
    if (provider === 'gemini') {
        return { apiKey: config.gemini?.apiKey?.trim() || undefined, baseUrl: config.gemini?.baseUrl?.trim() || undefined };
    }
    if (provider === 'anthropic') {
        return { apiKey: config.anthropic?.apiKey?.trim() || undefined, baseUrl: config.anthropic?.baseUrl?.trim() || undefined };
    }
    if (isVendorProvider(provider)) {
        const settings = config[provider];
        const preset: VendorPreset = VENDOR_PRESETS[provider];
        return {
            apiKey: settings?.apiKey?.trim() || preset.defaultApiKey,
            baseUrl: settings?.baseUrl?.trim() || undefined,
        };
    }
    return null;
}

/** 该渠道是否已配置到可使用的程度；MiniMax Code 使用服务端登录凭据 */
export function isProviderConfigured(config: AppConfig, provider: AiProviderId): boolean {
    if (provider === 'minimax-code' || provider === 'minimax-code-global') return true;
    if (provider === 'openai') {
        const active = config.openai?.instances?.find((instance) => instance.id === config.openai?.activeInstanceId);
        return Boolean(active?.apiKey?.trim());
    }
    if (provider === 'azure') {
        return Boolean(config.azure?.apiKey?.trim() && config.azure?.endpoint?.trim() && config.azure?.deploymentName?.trim());
    }
    // 本地 Ollama 使用内置占位 Key，不需要用户填写
    if (isVendorProvider(provider) && hasDefaultApiKey(provider)) return true;
    const settings = config[provider as keyof AppConfig] as { apiKey?: string } | undefined;
    return Boolean(settings?.apiKey?.trim());
}

/** 一类调用的渠道分工：主渠道 + 备用渠道，以及可选的模型覆盖 */
export interface ProviderAssignment {
    primary: AiProviderId;
    fallback: AiProviderId | null;
    /** 为该分工单独指定的模型；未设置时使用主渠道的默认模型 */
    primaryModel?: string;
    /** 为备用渠道单独指定的模型；未设置时使用备用渠道的默认模型 */
    fallbackModel?: string;
}

/** 未知取值一律回退到默认渠道，避免配置损坏时完全没有 AI 可用 */
function normalizeProvider(value: string | undefined, defaultProvider: AiProviderId): AiProviderId {
    return value && AI_PROVIDER_IDS.includes(value as AiProviderId) ? value as AiProviderId : defaultProvider;
}

function normalizeModelOverride(value: string | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
}

/**
 * 为一次调用选出主渠道、模型与备用渠道。
 * 主渠道：该分工单独设置的渠道，未设置时跟随 aiProvider；
 * 主模型：该分工单独设置的模型，未设置时跟随主渠道的默认模型；
 * 备用渠道：全局备用渠道，与主渠道及模型完全相同、未配置或留空时不启用。
 */
export function resolveProviderAssignment(config: AppConfig, role: AiRouteRole): ProviderAssignment {
    const defaultProvider = normalizeProvider(config.aiProvider, 'minimax');
    const primary = normalizeProvider(config.routing?.[role], defaultProvider);
    const primaryModel = normalizeModelOverride(role === 'vision' ? config.routing?.visionModel : config.routing?.textModel);
    const fallbackCandidate = config.routing?.fallback ? normalizeProvider(config.routing.fallback, defaultProvider) : null;
    const fallbackModel = normalizeModelOverride(config.routing?.fallbackModel);
    const sameChannelAndModel = fallbackCandidate === primary && (!fallbackModel || fallbackModel === primaryModel);
    const fallback = fallbackCandidate && !sameChannelAndModel && isProviderConfigured(config, fallbackCandidate)
        ? fallbackCandidate
        : null;
    return {
        primary,
        fallback,
        ...(primaryModel ? { primaryModel } : {}),
        ...(fallback && fallbackModel ? { fallbackModel } : {}),
    };
}