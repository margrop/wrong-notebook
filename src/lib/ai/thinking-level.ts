/**
 * 思考等级：按渠道与模型发送的推理强度档位，空值表示沿用服务端默认行为。
 * 本文件不依赖 Node 模块，设置界面也会引用。
 */
import type { AiProviderId } from '../config/types';

export type ThinkingLevel = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export const THINKING_LEVELS = [
    'none',
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
] as const satisfies readonly ThinkingLevel[];

const DEFAULT_THINKING_LEVELS: readonly ThinkingLevel[] = ['low', 'medium', 'high'];

/** 配置中的思考等级；非法或空值按未设置处理 */
export function normalizeThinkingLevel(value: unknown): ThinkingLevel | undefined {
    return typeof value === 'string' && (THINKING_LEVELS as readonly string[]).includes(value)
        ? value as ThinkingLevel
        : undefined;
}

/** 从数组或字符串列表中解析合法思考等级，并按从弱到强去重排序 */
export function parseThinkingLevels(value: unknown): ThinkingLevel[] | undefined {
    if (!Array.isArray(value)) return undefined;
    const found = new Set<ThinkingLevel>();
    for (const item of value) {
        if (typeof item !== 'string') continue;
        const normalized = normalizeThinkingLevel(item.trim().toLowerCase());
        if (normalized) found.add(normalized);
    }
    if (found.size === 0) return undefined;
    return THINKING_LEVELS.filter((level) => found.has(level));
}

/** 服务商模型列表中能反馈的思考能力与可选档位；缺省时按模型名推断 */
export interface ModelThinkingCapability {
    supported: boolean;
    /** 当前模型支持的可选思考等级（从弱到强）；不支持时为空数组 */
    levels: readonly ThinkingLevel[];
    /** provider：模型列表明确给出；model：按模型名推断 */
    source: 'provider' | 'model';
}

interface RawModelCapabilities {
    reasoning?: unknown;
    thinking?: unknown;
    effort?: unknown;
}

export interface RawModelEntry {
    id: string;
    thinking?: unknown;
    /** /api/ai/models 整理后的可选档位，或网关返回的思考等级列表 */
    thinkingLevels?: unknown;
    supportedThinkingLevels?: unknown;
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

/** 从 Anthropic capabilities.effort 读取支持状态和各档位开关 */
function anthropicEffortCapability(effort: unknown): { supported?: boolean; levels?: ThinkingLevel[] } {
    if (!effort || typeof effort !== 'object') return {};
    const record = effort as Record<string, unknown>;
    const supported = capabilityFlag(record);
    const levels = THINKING_LEVELS.filter((level) => capabilityFlag(record[level]) === true);
    return {
        supported,
        levels: levels.length > 0 ? levels : undefined,
    };
}

interface ModelLevelRule {
    pattern: RegExp;
    levels: readonly ThinkingLevel[];
}

const ANTHROPIC_RULES: readonly ModelLevelRule[] = [
    { pattern: /(^|\/)claude-(opus|sonnet|fable|mythos|haiku)-([5-9]|4[-.][6-9])/i, levels: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { pattern: /(^|\/)claude-(opus|sonnet|fable|mythos|haiku)-4/i, levels: ['low', 'medium', 'high'] },
    { pattern: /(^|\/)claude-3[-.]7-(sonnet|opus|haiku)/i, levels: ['low', 'medium', 'high'] },
];

const GEMINI_RULES: readonly ModelLevelRule[] = [
    { pattern: /gemini-4-(carbon|argon)/i, levels: ['low', 'medium', 'high'] },
    { pattern: /gemini-[4-9]/i, levels: ['low', 'medium', 'high', 'xhigh'] },
    { pattern: /gemini-3(\.\d+)?-flash/i, levels: ['minimal', 'low', 'medium', 'high'] },
    { pattern: /gemini-3/i, levels: ['low', 'medium', 'high'] },
    { pattern: /gemini-2\.5/i, levels: ['low', 'medium', 'high'] },
];

const OPENAI_RULES: readonly ModelLevelRule[] = [
    { pattern: /(^|\/)gpt-6(\.\d+)?-astra(-|:|$|\/)/i, levels: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { pattern: /(^|\/)gpt-[6-9]/i, levels: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] },
    { pattern: /(^|\/)gpt-5\.[1-9]/i, levels: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'] },
    { pattern: /(^|\/)gpt-5/i, levels: ['minimal', 'low', 'medium', 'high'] },
    { pattern: /(^|\/)gpt-oss(-|:|$|\/)/i, levels: ['low', 'medium', 'high'] },
    { pattern: /(^|\/)o[1-9]/i, levels: ['low', 'medium', 'high'] },
];

const MINIMAX_RULES: readonly ModelLevelRule[] = [
    { pattern: /(^|\/)minimax-m[4-9](\.\d+)?(-|:|$|\/)/i, levels: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { pattern: /(^|\/)minimax-m[23](\.\d+)?(-|:|$|\/)/i, levels: ['low', 'medium', 'high'] },
];

/** OpenAI 兼容渠道的推理模型族；只列明确以思考为卖点的名称，避免把普通模型误判为支持 */
const COMPATIBLE_RULES: readonly ModelLevelRule[] = [
    ...MINIMAX_RULES,
    { pattern: /(^|\/)glm-(5\.[3-9]|[6-9](\.\d+)?)(-|:|$|\/)/i, levels: ['low', 'high', 'max'] },
    { pattern: /(^|\/)glm-(4\.[5-9]|5(\.[0-2])?)(-|:|$|\/)/i, levels: ['low', 'medium', 'high'] },
    { pattern: /(^|\/)deepseek-(flash|v[4-9](\.\d+)?)(-|:|$|\/)/i, levels: ['none', 'low', 'high', 'max'] },
    { pattern: /(^|\/)deepseek-(reasoner|r1)(-|:|$|\/)/i, levels: ['low', 'medium', 'high'] },
    { pattern: /(^|\/)kimi-k[3-9](\.\d+)?(-|:|$|\/)/i, levels: ['low', 'high', 'max'] },
    { pattern: /(^|\/)kimi-k2(\.\d+)?(-|:|$|\/)/i, levels: ['low', 'medium', 'high'] },
    { pattern: /(^|\/)qwen(3\.[89]|[4-9](\.\d+)?)(-|:|$|\/)/i, levels: ['none', 'low', 'high', 'xhigh'] },
    { pattern: /(^|\/)(qwq|qwen3(\.[0-7])?)(-|:|$|\/)/i, levels: ['low', 'medium', 'high'] },
    { pattern: /(^|\/)step-[5-9](\.\d+)?-preview(-|:|$|\/)/i, levels: ['low', 'medium', 'high'] },
    { pattern: /(^|\/)step-[5-9](\.\d+)?(-|:|$|\/)/i, levels: ['low', 'medium', 'high', 'xhigh', 'max'] },
    { pattern: /(^|\/)step-[34](\.\d+)?(-|:|$|\/)/i, levels: ['low', 'medium', 'high'] },
    { pattern: /(^|\/)(doubao-seed|ark-code-latest)(-|:|$|\/)/i, levels: ['minimal', 'low', 'medium', 'high'] },
    { pattern: /(^|\/)grok-(4\.([6-9]|[1-9]\d+)|[5-9](\.\d+)?)(-|:|$|\/)/i, levels: ['low', 'medium', 'high', 'xhigh'] },
    { pattern: /(^|\/)grok-4(\.\d+)?(-|:|$|\/)/i, levels: ['none', 'low', 'medium', 'high'] },
    { pattern: /(^|\/)(mistral-large-4|mistral-small-2603)(-|:|$|\/|\.)/i, levels: ['none', 'low', 'medium', 'high'] },
    { pattern: /(^|\/)ernie-(light-dt|5(\.\d+)?)(-|:|$|\/)/i, levels: ['low', 'high', 'max'] },
    { pattern: /(^|\/)hy4(-|:|$|\/)/i, levels: ['none', 'high'] },
    { pattern: /(^|\/)hy3(-|:|$|\/)/i, levels: ['none', 'low', 'high'] },
    { pattern: /(^|\/)mimo-v2(\.\d+)?(-|:|$|\/)/i, levels: ['none', 'high'] },
    { pattern: /(^|\/)longcat-(2\.5|flash-thinking)(-|:|$|\/)/i, levels: ['none', 'high'] },
];

function matchRules(rules: readonly ModelLevelRule[], model: string): readonly ThinkingLevel[] | undefined {
    return rules.find((rule) => rule.pattern.test(model))?.levels;
}

/** 按渠道与模型名推断支持的思考等级列表；未匹配时返回 undefined */
function inferModelLevels(provider: AiProviderId, model: string): readonly ThinkingLevel[] | undefined {
    if (provider === 'anthropic') return matchRules(ANTHROPIC_RULES, model);
    if (provider === 'gemini') return matchRules(GEMINI_RULES, model);
    if (provider === 'minimax-code' || provider === 'minimax-code-global') return matchRules(COMPATIBLE_RULES, model);
    if (provider === 'azure') return matchRules(OPENAI_RULES, model);
    // 多模型聚合网关（OpenAI / Responses / OpenRouter / 硅基流动 / 腾讯 TokenHub）同时识别各家模型名
    if (
        provider === 'openai' ||
        provider === 'openai-responses' ||
        provider === 'openrouter' ||
        provider === 'siliconflow' ||
        provider === 'siliconflow-global' ||
        provider === 'hunyuan'
    ) {
        return matchRules(OPENAI_RULES, model)
            ?? matchRules(COMPATIBLE_RULES, model)
            ?? matchRules(ANTHROPIC_RULES, model)
            ?? matchRules(GEMINI_RULES, model);
    }
    return matchRules(COMPATIBLE_RULES, model);
}

/** 服务商确认模型支持推理但未给出具体档位清单时，按模型名补全或回退到基础三档 */
function fallbackLevels(provider: AiProviderId, model: string): readonly ThinkingLevel[] {
    return inferModelLevels(provider, model) ?? DEFAULT_THINKING_LEVELS;
}

/** OpenAI 兼容模型的模型列表可能用 supported_parameters 或 capabilities 描述推理能力 */
function openAICompatibleCapability(provider: AiProviderId, entry: RawModelEntry): ModelThinkingCapability | undefined {
    const explicitLevels = parseThinkingLevels(entry.thinkingLevels) ?? parseThinkingLevels(entry.supportedThinkingLevels);
    let supported: boolean | undefined;

    if (Array.isArray(entry.supported_parameters)) {
        const parameters = entry.supported_parameters.filter((item): item is string => typeof item === 'string');
        supported = parameters.some((item) => ['reasoning', 'reasoning_effort', 'include_reasoning', 'thinking'].includes(item));
    } else {
        supported = capabilityFlag(entry.capabilities?.reasoning)
            ?? capabilityFlag(entry.capabilities?.thinking)
            ?? capabilityFlag(entry.thinking);
    }

    if (supported === false) return { supported: false, levels: [], source: 'provider' };
    if (supported === true || explicitLevels) {
        return {
            supported: true,
            levels: explicitLevels ?? fallbackLevels(provider, entry.id),
            source: 'provider',
        };
    }
    return undefined;
}

/**
 * 从模型列表条目读出思考能力与可选档位：Gemini 用 thinking/supportedThinkingLevels，
 * Anthropic 用 capabilities.effort / capabilities.thinking，OpenAI 及兼容渠道用 supported_parameters / capabilities。
 * 没有反馈时返回 undefined。
 */
export function providerThinkingCapability(provider: AiProviderId, entry: RawModelEntry): ModelThinkingCapability | undefined {
    const explicitLevels = parseThinkingLevels(entry.thinkingLevels) ?? parseThinkingLevels(entry.supportedThinkingLevels);

    if (provider === 'gemini') {
        const flag = capabilityFlag(entry.thinking);
        if (flag === false) return { supported: false, levels: [], source: 'provider' };
        if (flag === true || explicitLevels) {
            return {
                supported: true,
                levels: explicitLevels ?? fallbackLevels('gemini', entry.id),
                source: 'provider',
            };
        }
        return undefined;
    }

    if (provider === 'anthropic') {
        const effort = anthropicEffortCapability(entry.capabilities?.effort);
        const thinkingFlag = capabilityFlag(entry.capabilities?.thinking);
        const flag = effort.supported ?? thinkingFlag;
        if (flag === false && thinkingFlag !== true) {
            return { supported: false, levels: [], source: 'provider' };
        }
        const levels = explicitLevels ?? effort.levels;
        if (flag === true || thinkingFlag === true || levels) {
            return {
                supported: true,
                levels: levels ?? fallbackLevels('anthropic', entry.id),
                source: 'provider',
            };
        }
        return undefined;
    }

    return openAICompatibleCapability(provider, entry);
}

/** 思考能力与可选档位：优先采用模型列表反馈，没有反馈时按模型名推断 */
export function resolveThinkingCapability(
    provider: AiProviderId,
    model: string,
    entry?: RawModelEntry | null,
): ModelThinkingCapability {
    const fromProvider = entry ? providerThinkingCapability(provider, entry) : undefined;
    if (fromProvider !== undefined) return fromProvider;
    const levels = inferModelLevels(provider, model);
    return levels
        ? { supported: true, levels, source: 'model' }
        : { supported: false, levels: [], source: 'model' };
}

const GEMINI_25_BUDGETS: Record<ThinkingLevel, number> = {
    none: 0,
    minimal: 1024,
    low: 1024,
    medium: 8192,
    high: 24576,
    xhigh: 24576,
    max: 24576,
};

export type GeminiThinkingLevelValue = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

/** Gemini 2.5 按 token 预算发送思考等级；Gemini 3 起改用 thinkingLevel 字符串并按代际裁剪非法档位 */
export function geminiThinkingConfig(
    model: string,
    level: ThinkingLevel,
): { thinkingLevel: GeminiThinkingLevelValue } | { thinkingBudget: number } {
    if (/gemini-[3-9]/i.test(model)) {
        const isGemini4Plus = /gemini-[4-9]/i.test(model);
        const supportsXhigh = isGemini4Plus && !/gemini-4-(carbon|argon)/i.test(model);
        let mapped = level;
        if (mapped === 'max') mapped = supportsXhigh ? 'xhigh' : 'high';
        if (mapped === 'xhigh' && !supportsXhigh) mapped = 'high';
        if (mapped === 'none') mapped = isGemini4Plus ? 'low' : 'minimal';
        if (mapped === 'minimal' && isGemini4Plus) mapped = 'low';
        return { thinkingLevel: mapped as GeminiThinkingLevelValue };
    }
    return { thinkingBudget: GEMINI_25_BUDGETS[level] };
}

/**
 * 将通用思考等级按 OpenAI 兼容模型的原生档位规范化：
 * - GLM-5.3+、Kimi K3+、百度 ERNIE-5/Light-DT 只接受 low / high / max；
 * - Doubao Seed 最高到 high；xAI Grok 4.6+ 不支持 none 且最高到 xhigh（早于 4.6 最高到 high）；
 * - Mistral 4 / Grok 4.0~4.5 支持 none / low / medium / high（gpt-oss 不含 none）；
 * - 腾讯混元 Hy4（none / high）、Hy3（none / low / high），小米 MiMo V2 与美团 LongCat（none / high）。
 */
export function normalizeOpenAICompatibleEffort(model: string, level: ThinkingLevel | undefined): ThinkingLevel | undefined {
    if (!level) return undefined;
    if (/(^|\/)(glm-(5\.[3-9]|[6-9](\.\d+)?)|kimi-k[3-9](\.\d+)?|ernie-(light-dt|5(\.\d+)?))(-|$|\/)/i.test(model)) {
        if (level === 'none' || level === 'minimal') return 'low';
        if (level === 'medium') return 'high';
        if (level === 'xhigh') return 'max';
        return level;
    }
    if (/(^|\/)(doubao-seed|ark-code-latest)(-|$|\/)/i.test(model)) {
        if (level === 'none') return 'minimal';
        if (level === 'xhigh' || level === 'max') return 'high';
        return level;
    }
    if (/(^|\/)grok-(4\.([6-9]|[1-9]\d+)|[5-9](\.\d+)?)(-|$|\/)/i.test(model)) {
        if (level === 'none' || level === 'minimal') return 'low';
        if (level === 'max') return 'xhigh';
        return level;
    }
    if (/(^|\/)(grok-4(\.\d+)?|mistral-large-4|mistral-small-2603)(-|$|\/|\.)/i.test(model)) {
        if (level === 'minimal') return 'low';
        if (level === 'xhigh' || level === 'max') return 'high';
        return level;
    }
    if (/(^|\/)gpt-oss(-|$|\/)/i.test(model)) {
        if (level === 'none' || level === 'minimal') return 'low';
        if (level === 'xhigh' || level === 'max') return 'high';
        return level;
    }
    if (/(^|\/)(hy4|mimo-v2(\.\d+)?|longcat-(2\.5|flash-thinking))(-|$|\/)/i.test(model)) {
        return level === 'none' ? 'none' : 'high';
    }
    if (/(^|\/)hy3(-|$|\/)/i.test(model)) {
        if (level === 'none') return 'none';
        if (level === 'minimal') return 'low';
        if (level === 'medium' || level === 'xhigh' || level === 'max') return 'high';
        return level;
    }
    return level;
}

export type OpenAICompatibleThinkingParams =
    | { reasoning_effort: ThinkingLevel | 'no_think' }
    | { thinking: { type: 'enabled' | 'disabled' } }
    | Record<string, never>;

/**
 * 按渠道地址和模型生成 Chat Completions 思考控制参数：
 * - 小米 MiMo 官网与美团 LongCat 官网使用 `thinking: { type: 'enabled' | 'disabled' }`；
 * - 腾讯混元 / TokenHub 官方地址的 Hy3/Hy4 关闭思考时映射为 `reasoning_effort: 'no_think'`；
 * - 其余兼容接口或聚合网关发送规范化后的 `reasoning_effort`。
 */
export function parseEndpointHostname(baseURL: string): string | null {
    const trimmed = baseURL.trim();
    if (!trimmed) return null;
    try {
        return new URL(trimmed).hostname.toLowerCase();
    } catch {
        try {
            return new URL(`https://${trimmed}`).hostname.toLowerCase();
        } catch {
            return null;
        }
    }
}

export function isEndpointDomain(hostname: string | null, domain: string): boolean {
    return hostname !== null && (hostname === domain || hostname.endsWith(`.${domain}`));
}

export function openAICompatibleThinkingParams(
    baseURL: string,
    model: string,
    level: ThinkingLevel | undefined,
): OpenAICompatibleThinkingParams {
    if (!level) return {};
    const hostname = parseEndpointHostname(baseURL);
    const isNativeBinaryThinking =
        (isEndpointDomain(hostname, 'xiaomimimo.com') && /(^|\/)mimo-v2(\.\d+)?(-|$|\/)/i.test(model)) ||
        (isEndpointDomain(hostname, 'longcat.chat') && /(^|\/)longcat/i.test(model));
    if (isNativeBinaryThinking) {
        return { thinking: { type: level === 'none' ? 'disabled' : 'enabled' } };
    }
    const effort = normalizeOpenAICompatibleEffort(model, level);
    if (!effort) return {};
    const isTencentEndpoint =
        isEndpointDomain(hostname, 'tencentmaas.com') ||
        isEndpointDomain(hostname, 'hunyuan.cloud.tencent.com');
    if (isTencentEndpoint && /(^|\/)hy[34](-|$)/i.test(model) && effort === 'none') {
        return { reasoning_effort: 'no_think' };
    }
    return { reasoning_effort: effort };
}
