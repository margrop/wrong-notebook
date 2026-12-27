/**
 * 思考等级：按渠道与模型发送的推理强度档位，空值表示沿用服务端默认行为。
 * 本文件不依赖 Node 模块，设置界面也会引用。
 */
import type { AiProviderId } from '../config/types';
import type { AiCallKind } from './usage';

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
    // 多模型聚合网关（OpenAI / Responses / OpenRouter / TrustedRouter / 硅基流动 / 腾讯 TokenHub）同时识别各家模型名
    if (
        provider === 'openai' ||
        provider === 'openai-responses' ||
        provider === 'openrouter' ||
        provider === 'trustedrouter' ||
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

/** UI 面向用户展示的 4 个 AI 任务分组 */
export type ThinkingTaskGroup = 'recognize' | 'light' | 'reasoning' | 'visual';

export const THINKING_TASK_GROUPS = [
    'recognize',
    'light',
    'reasoning',
    'visual',
] as const satisfies readonly ThinkingTaskGroup[];

/** 顶层思考策略预设：channel 沿用各渠道默认，economy/balanced 为一键预设，custom 按任务组覆盖 */
export type ThinkingStrategy = 'channel' | 'economy' | 'balanced' | 'custom';

export const THINKING_STRATEGIES = [
    'channel',
    'economy',
    'balanced',
    'custom',
] as const satisfies readonly ThinkingStrategy[];

export type ThinkingTaskOverrides = Partial<Record<ThinkingTaskGroup, ThinkingLevel>>;

export interface ThinkingPolicyConfig {
    strategy?: ThinkingStrategy;
    taskLevels?: ThinkingTaskOverrides;
}

/** 内部全部 AiCallKind 到 4 个业务任务组的静态映射 */
export const TASK_GROUP_BY_KIND: Record<AiCallKind, ThinkingTaskGroup> = {
    analyze: 'recognize',
    split: 'recognize',
    retag: 'recognize',
    grade: 'light',
    latex: 'light',
    mastery: 'light',
    reanswer: 'reasoning',
    practice: 'reasoning',
    exam: 'reasoning',
    figure: 'visual',
    geogebra: 'visual',
    animation: 'visual',
};

/** 预设策略表：省钱优先与均衡模式 */
export const THINKING_STRATEGY_PRESETS: Record<
    Exclude<ThinkingStrategy, 'channel' | 'custom'>,
    Record<ThinkingTaskGroup, ThinkingLevel>
> = {
    economy: {
        recognize: 'minimal',
        light: 'none',
        reasoning: 'medium',
        visual: 'low',
    },
    balanced: {
        recognize: 'low',
        light: 'none',
        reasoning: 'high',
        visual: 'medium',
    },
};

const LEVEL_RANK: Record<ThinkingLevel, number> = {
    none: 0,
    minimal: 1,
    low: 2,
    medium: 3,
    high: 4,
    xhigh: 5,
    max: 6,
};

/** 规范化思考策略配置：过滤非法值与空覆盖，确保序列化干净 */
export function normalizeThinkingPolicy(value: unknown): ThinkingPolicyConfig {
    if (!value || typeof value !== 'object') return { strategy: 'channel' };
    const record = value as Record<string, unknown>;
    const strategy: ThinkingStrategy =
        typeof record.strategy === 'string' && (THINKING_STRATEGIES as readonly string[]).includes(record.strategy)
            ? record.strategy as ThinkingStrategy
            : 'channel';
    const rawLevels = record.taskLevels;
    const taskLevels: ThinkingTaskOverrides = {};
    if (rawLevels && typeof rawLevels === 'object') {
        for (const group of THINKING_TASK_GROUPS) {
            const level = normalizeThinkingLevel((rawLevels as Record<string, unknown>)[group]);
            if (level) taskLevels[group] = level;
        }
    }
    return Object.keys(taskLevels).length > 0 ? { strategy, taskLevels } : { strategy };
}

/**
 * 将期望的思考等级夹紧到目标模型实际支持的档位集合中：
 * - 精确命中直接返回；
 * - 期望 'none' 时取支持的最低档（如 Gemini 3 Flash -> 'minimal'，Claude/GLM-5.3 -> 'low'）；
 * - 期望非 'none' 时若存在非 'none' 档位，绝不退化成 'none'（防止二元开关模型在 low 时误关思考）；
 * - 等距时按 tieBreak 决定向下控成本或向上保质量。
 */
export function clampThinkingLevel(
    desired: ThinkingLevel,
    supportedLevels: readonly ThinkingLevel[],
    tieBreak: 'down' | 'up' = 'down',
): ThinkingLevel | undefined {
    if (supportedLevels.length === 0) return undefined;
    if (supportedLevels.includes(desired)) return desired;

    const sorted = [...supportedLevels].sort((a, b) => LEVEL_RANK[a] - LEVEL_RANK[b]);
    if (desired === 'none') return sorted[0];

    const activeCandidates = sorted.filter((level) => level !== 'none');
    const pool = activeCandidates.length > 0 ? activeCandidates : sorted;

    const targetRank = LEVEL_RANK[desired];
    let best = pool[0];
    let bestDist = Math.abs(LEVEL_RANK[best] - targetRank);

    for (let i = 1; i < pool.length; i++) {
        const candidate = pool[i];
        const dist = Math.abs(LEVEL_RANK[candidate] - targetRank);
        if (dist < bestDist || (dist === bestDist && tieBreak === 'up')) {
            best = candidate;
            bestDist = dist;
        }
    }
    return best;
}

/**
 * 计算单次调用最终发送给 Provider 的思考等级：
 * - 命中全局策略/任务覆盖时，结合目标模型能力做校验与自动夹紧（非推理模型静默返回 undefined）；
 * - 未命中任务覆盖（或策略为 channel）时，回退渠道级默认配置，保持存量行为。
 */
export function resolveEffectiveThinkingLevel(params: {
    provider: AiProviderId;
    model: string;
    kind: AiCallKind;
    channelLevel?: ThinkingLevel;
    policy?: ThinkingPolicyConfig;
}): ThinkingLevel | undefined {
    const { provider, model, kind, channelLevel, policy } = params;
    const strategy = policy?.strategy ?? 'channel';
    const group = TASK_GROUP_BY_KIND[kind];

    let taskDesired: ThinkingLevel | undefined;
    if (strategy === 'custom') {
        taskDesired = normalizeThinkingLevel(policy?.taskLevels?.[group]);
    } else if (strategy !== 'channel') {
        taskDesired = THINKING_STRATEGY_PRESETS[strategy][group];
    }

    if (taskDesired !== undefined) {
        const capability = resolveThinkingCapability(provider, model);
        if (!capability.supported) return undefined;
        const tieBreak = group === 'reasoning' ? 'up' : 'down';
        return clampThinkingLevel(taskDesired, capability.levels, tieBreak);
    }

    return normalizeThinkingLevel(channelLevel);
}
