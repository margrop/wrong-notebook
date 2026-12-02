/**
 * 模型思考等级的统一类型与模型列表元数据解析。
 * 不按模型名猜能力：只有模型列表明确返回等级时才生成可选项。
 */

export const REASONING_LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type ReasoningLevel = typeof REASONING_LEVELS[number];
export type ReasoningEffort = 'default' | ReasoningLevel;

const LEVEL_ALIASES: Record<string, ReasoningLevel> = {
    none: 'none', off: 'none', disabled: 'none',
    minimal: 'minimal', low: 'low', medium: 'medium', moderate: 'medium',
    high: 'high', xhigh: 'xhigh', 'x-high': 'xhigh', extra_high: 'xhigh',
    max: 'max', maximum: 'max',
};

/** 按从低到高的固定顺序返回去重后的等级，忽略默认档与未知值 */
export function normalizeReasoningLevels(value: unknown): ReasoningLevel[] {
    if (typeof value === 'string') {
        const level = LEVEL_ALIASES[value.trim().toLowerCase()];
        return level ? [level] : [];
    }
    if (Array.isArray(value)) {
        const levels = value.flatMap(normalizeReasoningLevels);
        return REASONING_LEVELS.filter(level => levels.includes(level));
    }
    return [];
}

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
    return typeof value === 'string' && (value === 'default' || normalizeReasoningLevels(value).length === 1);
}

// 兼容网关常用字段：优先读取明确的支持列表，再递归检查 reasoning/thinking 等能力对象。
const LEVEL_KEYS = new Set([
    'reasoning_efforts', 'reasoningEfforts', 'supported_reasoning_efforts', 'supportedReasoningEfforts',
    'reasoning_levels', 'reasoningLevels', 'supported_reasoning_levels', 'supportedReasoningLevels',
    'thinking_levels', 'thinkingLevels', 'supported_thinking_levels', 'supportedThinkingLevels',
    'thinking_level', 'thinkingLevel', 'supported_levels', 'supportedLevels', 'efforts', 'effort',
]);

export function extractReasoningLevels(metadata: unknown): ReasoningLevel[] {
    const seen = new Set<object>();
    const visit = (value: unknown): ReasoningLevel[] => {
        if (!value || typeof value !== 'object' || seen.has(value)) return [];
        seen.add(value);
        if (Array.isArray(value)) return value.flatMap(visit);
        const record = value as Record<string, unknown>;
        for (const [key, child] of Object.entries(record)) {
            if (LEVEL_KEYS.has(key)) {
                const levels = normalizeReasoningLevels(child);
                if (levels.length > 0) return levels;
            }
        }
        // 仅递归能力相关对象，避免把价格、上下文长度等无关扩展误认为思考等级。
        return Object.entries(record)
            .filter(([key]) => /reasoning|thinking|capabilit|support/i.test(key))
            .flatMap(([, child]) => visit(child));
    };
    return visit(metadata);
}
