/**
 * 思考等级：按渠道发送的推理强度档位，空值表示沿用服务端默认行为。
 * 本文件不依赖 Node 模块，设置界面也会引用。
 */
import type { AiProviderId } from '../config/types';

export type ThinkingLevel = 'low' | 'medium' | 'high';

export const THINKING_LEVELS = ['low', 'medium', 'high'] as const satisfies readonly ThinkingLevel[];

/** 配置中的思考等级；非法或空值按未设置处理 */
export function normalizeThinkingLevel(value: unknown): ThinkingLevel | undefined {
    return typeof value === 'string' && (THINKING_LEVELS as readonly string[]).includes(value)
        ? value as ThinkingLevel
        : undefined;
}

/** 服务商模型列表中能反馈的思考能力；缺省时按模型名推断 */
export interface ModelThinkingCapability {
    supported: boolean;
    /** provider：模型列表明确给出；model：按模型名推断 */
    source: 'provider' | 'model';
}

interface RawModelCapabilities {
    reasoning?: unknown;
    thinking?: unknown;
}

export interface RawModelEntry {
    id: string;
    thinking?: unknown;
    supported_parameters?: unknown;
    capabilities?: RawModelCapabilities;
}

function capabilityFlag(value: unknown): boolean | undefined {
    if (typeof value === 'boolean') return value;
    if (value && typeof value === 'object' && 'supported' in value) {
        const supported = value.supported;
        if (typeof supported === 'boolean') return supported;
    }
    return undefined;
}

/** OpenAI 兼容模型的模型列表可能用 supported_parameters 或 capabilities 描述推理能力 */
function openAICompatibleCapability(entry: RawModelEntry): boolean | undefined {
    if (Array.isArray(entry.supported_parameters)) {
        const parameters = entry.supported_parameters.filter((item): item is string => typeof item === 'string');
        return parameters.some((item) => ['reasoning', 'reasoning_effort', 'include_reasoning', 'thinking'].includes(item));
    }
    return capabilityFlag(entry.capabilities?.reasoning)
        ?? capabilityFlag(entry.capabilities?.thinking)
        ?? capabilityFlag(entry.thinking);
}

/**
 * 从模型列表条目读出思考能力：Gemini 用 thinking 字段，Anthropic 用 capabilities.thinking，
 * OpenAI 及兼容渠道用 supported_parameters / capabilities。没有反馈时返回 undefined。
 */
export function providerThinkingCapability(provider: AiProviderId, entry: RawModelEntry): boolean | undefined {
    if (provider === 'gemini') return capabilityFlag(entry.thinking);
    if (provider === 'anthropic') return capabilityFlag(entry.capabilities?.thinking);
    return openAICompatibleCapability(entry);
}

/** 常见推理模型名：模型列表没有能力反馈时用来推断 */
const ANTHROPIC_THINKING = /^claude-(opus|sonnet|fable|mythos|haiku)-(3-7|[4-9])/i;
const GEMINI_THINKING = /gemini-(2\.5|3|4|5)/i;
const OPENAI_THINKING = /^(o[1-9]|gpt-(5|6|7))/i;
/** OpenAI 兼容渠道的推理模型族；只列明确以思考为卖点的名称，避免把普通模型误判为支持 */
const COMPATIBLE_THINKING = /(^|\/)(deepseek-(reasoner|r1)|qwq|qwen(3|4)(\.\d+)?|glm-(4\.[5-9]|[56](\.\d+)?)|kimi-k[23](\.\d+)?|minimax-m[2-9](\.\d+)?|doubao-seed|step-[3-9](\.\d+)?)(-|$|\/)/i;

function inferThinkingSupport(provider: AiProviderId, model: string): boolean {
    if (provider === 'anthropic') return ANTHROPIC_THINKING.test(model);
    if (provider === 'gemini') return GEMINI_THINKING.test(model);
    if (provider === 'azure' || provider === 'openai' || provider === 'openai-responses') return OPENAI_THINKING.test(model);
    if (provider === 'minimax-code' || provider === 'minimax-code-global') return /^minimax-m[2-9]/i.test(model);
    return COMPATIBLE_THINKING.test(model);
}

/** 思考能力：优先采用模型列表反馈，没有反馈时按模型名推断 */
export function resolveThinkingCapability(
    provider: AiProviderId,
    model: string,
    entry?: RawModelEntry | null,
): ModelThinkingCapability {
    const fromProvider = entry ? providerThinkingCapability(provider, entry) : undefined;
    if (fromProvider !== undefined) return { supported: fromProvider, source: 'provider' };
    return { supported: inferThinkingSupport(provider, model), source: 'model' };
}

/** Gemini 2.5 按 token 预算发送思考等级；Gemini 3 起改用 thinkingLevel 字符串 */
export function geminiThinkingConfig(model: string, level: ThinkingLevel): { thinkingLevel: ThinkingLevel } | { thinkingBudget: number } {
    if (/gemini-(3|4|5)/i.test(model)) return { thinkingLevel: level };
    const budgets: Record<ThinkingLevel, number> = { low: 1024, medium: 8192, high: 24576 };
    return { thinkingBudget: budgets[level] };
}
