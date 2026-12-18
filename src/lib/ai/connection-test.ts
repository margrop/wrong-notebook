import { isVendorProvider } from "@/lib/ai/vendor-presets";
import { resolveProviderAssignment } from "@/lib/ai/routing";
import type { AiProviderId } from "@/lib/config/types";
import type { ThinkingLevel } from "@/lib/ai/thinking-level";
import type { AppConfig } from "@/types/api";

/** /api/ai/test 的请求体 */
export interface AITestRequest {
    provider: AiProviderId;
    /** MiniMax Code 使用已登录的凭据，不需要 apiKey */
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    // Azure 特有
    endpoint?: string;
    deploymentName?: string;
    apiVersion?: string;
    /** 思考等级；与正常调用使用同一档位 */
    thinkingLevel?: ThinkingLevel;
    // 语言
    language?: 'zh' | 'en';
}

/** /api/ai/test 的响应体 */
export interface AITestResponse {
    success: boolean;
    textSupport: boolean;
    visionSupport: boolean;
    textError?: string;
    visionError?: string;
    /** 服务商的原始报错，便于管理员排查 */
    textErrorDetail?: string;
    visionErrorDetail?: string;
    modelInfo?: string;
}

/** 设置页「测试连接」发给 /api/ai/test 的请求体；缺少必填项时返回错误码 */
export type ConnectionTestRequest =
    | { ok: true; body: Record<string, unknown> }
    | { ok: false; error: 'API_KEY_REQUIRED' | 'AZURE_CONFIG_INCOMPLETE' | 'UNSUPPORTED_PROVIDER' };

/** 需要测试的路由目标：渠道及可选的模型覆盖 */
export interface RoutedTestTarget {
    provider: AiProviderId;
    model?: string;
}

/** 为指定渠道（及可选模型覆盖）生成测试请求；provider 未配置完整时返回错误码 */
export function buildProviderTestRequest(
    config: AppConfig,
    provider: AiProviderId,
    language: string,
    modelOverride?: string,
): ConnectionTestRequest {
    const override = modelOverride?.trim() || undefined;

    if (provider === 'openai') {
        const instance = config.openai?.instances?.find((item) => item.id === config.openai?.activeInstanceId);
        if (!instance?.apiKey) return { ok: false, error: 'API_KEY_REQUIRED' };
        return {
            ok: true,
            body: {
                provider,
                apiKey: instance.apiKey,
                baseUrl: instance.baseUrl,
                model: override ?? instance.model,
                thinkingLevel: instance.thinkingLevel,
                language,
            },
        };
    }

    if (provider === 'azure') {
        const azure = config.azure;
        if (!azure?.apiKey || !azure.endpoint || !(override ?? azure.deploymentName)) return { ok: false, error: 'AZURE_CONFIG_INCOMPLETE' };
        return {
            ok: true,
            body: {
                provider,
                apiKey: azure.apiKey,
                endpoint: azure.endpoint,
                deploymentName: override ?? azure.deploymentName,
                apiVersion: azure.apiVersion,
                model: override ?? azure.model,
                thinkingLevel: azure.thinkingLevel,
                language,
            },
        };
    }

    // MiniMax Code 使用服务端保存的登录凭据，只需要模型（两个站点各自读取配置）
    if (provider === 'minimax-code') {
        return { ok: true, body: { provider, model: override ?? config.minimaxCode?.model, thinkingLevel: config.minimaxCode?.thinkingLevel, language } };
    }
    if (provider === 'minimax-code-global') {
        return { ok: true, body: { provider, model: override ?? config.minimaxCodeGlobal?.model, thinkingLevel: config.minimaxCodeGlobal?.thinkingLevel, language } };
    }

    // Gemini、Anthropic 与国产大模型渠道的配置结构相同：apiKey、baseUrl、model
    if (provider === 'gemini' || provider === 'anthropic' || isVendorProvider(provider)) {
        const settings = config[provider];
        if (!settings?.apiKey) return { ok: false, error: 'API_KEY_REQUIRED' };
        return {
            ok: true,
            body: {
                provider,
                apiKey: settings.apiKey,
                baseUrl: settings.baseUrl,
                model: override ?? settings.model,
                thinkingLevel: settings.thinkingLevel,
                language,
            },
        };
    }

    return { ok: false, error: 'UNSUPPORTED_PROVIDER' };
}

/** 设置中的主渠道测试请求 */
export function buildConnectionTestRequest(config: AppConfig, language: string): ConnectionTestRequest {
    return buildProviderTestRequest(config, config.aiProvider, language);
}

/** 需要测试的渠道：按分工用到的识别、文本与备用渠道，去重后逐个测试 */
export function routedProviders(config: AppConfig): AiProviderId[] {
    const providers = new Set<AiProviderId>();
    for (const role of ['vision', 'text'] as const) {
        const assignment = resolveProviderAssignment(config, role);
        providers.add(assignment.primary);
        if (assignment.fallback) providers.add(assignment.fallback);
    }
    return [...providers];
}

/** 需要测试的渠道与模型组合：同一渠道在图片/文本指定了不同模型时分别测试 */
export function routedTargets(config: AppConfig): RoutedTestTarget[] {
    const seen = new Set<string>();
    const targets: RoutedTestTarget[] = [];
    const add = (provider: AiProviderId, model?: string) => {
        const key = `${provider}:${model ?? ''}`;
        if (seen.has(key)) return;
        seen.add(key);
        targets.push(model ? { provider, model } : { provider });
    };
    for (const role of ['vision', 'text'] as const) {
        const assignment = resolveProviderAssignment(config, role);
        add(assignment.primary, assignment.primaryModel);
        if (assignment.fallback) add(assignment.fallback, assignment.fallbackModel);
    }
    return targets;
}
