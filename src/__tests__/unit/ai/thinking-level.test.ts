import { describe, expect, it } from 'vitest';
import {
    THINKING_LEVELS,
    geminiThinkingConfig,
    normalizeOpenAICompatibleEffort,
    normalizeThinkingLevel,
    openAICompatibleThinkingParams,
    parseThinkingLevels,
    resolveThinkingCapability,
} from '@/lib/ai/thinking-level';

describe('思考等级配置', () => {
    it('支持 none / minimal / low / medium / high / xhigh / max，其余值按未设置处理', () => {
        for (const level of THINKING_LEVELS) {
            expect(normalizeThinkingLevel(level)).toBe(level);
        }
        expect(normalizeThinkingLevel('ultra')).toBeUndefined();
        expect(normalizeThinkingLevel('')).toBeUndefined();
        expect(normalizeThinkingLevel(undefined)).toBeUndefined();
    });

    it('解析档位数组时去重并按从弱到强排序', () => {
        expect(parseThinkingLevels(['MAX', 'low', 'xhigh', 'low', 'invalid'])).toEqual(['low', 'xhigh', 'max']);
        expect(parseThinkingLevels(['unknown'])).toBeUndefined();
        expect(parseThinkingLevels(null)).toBeUndefined();
    });
});

describe('模型思考能力', () => {
    it('Gemini 模型列表的 thinking 与 supportedThinkingLevels 字段优先于模型名推断', () => {
        expect(resolveThinkingCapability('gemini', 'gemini-2.0-flash', { id: 'gemini-2.0-flash', thinking: true })).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high'],
            source: 'provider',
        });
        expect(resolveThinkingCapability('gemini', 'gemini-4-hydrogen', {
            id: 'gemini-4-hydrogen',
            thinking: true,
            supportedThinkingLevels: ['LOW', 'MEDIUM', 'HIGH', 'XHIGH'],
        })).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh'],
            source: 'provider',
        });
        expect(resolveThinkingCapability('gemini', 'gemini-2.5-flash', { id: 'gemini-2.5-flash', thinking: false })).toEqual({
            supported: false,
            levels: [],
            source: 'provider',
        });
    });

    it('Anthropic 模型列表优先读取 capabilities.effort，其次读取 capabilities.thinking', () => {
        expect(resolveThinkingCapability('anthropic', 'claude-sonnet-5-5', {
            id: 'claude-sonnet-5-5',
            capabilities: {
                thinking: { supported: true },
                effort: {
                    supported: true,
                    low: { supported: true },
                    medium: { supported: true },
                    high: { supported: true },
                    xhigh: { supported: true },
                    max: { supported: true },
                },
            },
        })).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh', 'max'],
            source: 'provider',
        });
        expect(resolveThinkingCapability('anthropic', 'claude-sonnet-4-5', {
            id: 'claude-sonnet-4-5',
            capabilities: { thinking: { supported: true } },
        })).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high'],
            source: 'provider',
        });
        expect(resolveThinkingCapability('anthropic', 'claude-haiku-3', {
            id: 'claude-haiku-3',
            capabilities: { thinking: { supported: false } },
        })).toEqual({
            supported: false,
            levels: [],
            source: 'provider',
        });
    });

    it('OpenAI 兼容渠道从 supported_parameters 或 capabilities 读推理能力', () => {
        expect(resolveThinkingCapability('deepseek', 'custom-model', {
            id: 'custom-model',
            supported_parameters: ['temperature', 'reasoning_effort'],
        })).toEqual({ supported: true, levels: ['low', 'medium', 'high'], source: 'provider' });
        expect(resolveThinkingCapability('deepseek', 'custom-model', {
            id: 'custom-model',
            capabilities: { reasoning: { supported: true } },
        })).toEqual({ supported: true, levels: ['low', 'medium', 'high'], source: 'provider' });
        expect(resolveThinkingCapability('deepseek', 'custom-model', {
            id: 'custom-model',
            supported_parameters: ['temperature'],
        })).toEqual({ supported: false, levels: [], source: 'provider' });
    });

    it('没有模型列表反馈时按常见模型名推断是否支持及可用档位', () => {
        expect(resolveThinkingCapability('openai', 'gpt-6.2-sol')).toEqual({
            supported: true,
            levels: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openai', 'gpt-6.2-astra')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openai', 'gpt-4o')).toEqual({ supported: false, levels: [], source: 'model' });
        expect(resolveThinkingCapability('azure', 'o3-mini')).toEqual({ supported: true, levels: ['low', 'medium', 'high'], source: 'model' });
        expect(resolveThinkingCapability('anthropic', 'claude-sonnet-5-5')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('anthropic', 'claude-sonnet-4-5')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('gemini', 'gemini-4-hydrogen')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh'],
            source: 'model',
        });
        expect(resolveThinkingCapability('gemini', 'gemini-4-carbon')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('gemini', 'gemini-3.8-flash')).toEqual({
            supported: true,
            levels: ['minimal', 'low', 'medium', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('gemini', 'gemini-2.5-flash')).toEqual({ supported: true, levels: ['low', 'medium', 'high'], source: 'model' });
        expect(resolveThinkingCapability('gemini', 'gemini-2.0-flash')).toEqual({ supported: false, levels: [], source: 'model' });
        expect(resolveThinkingCapability('deepseek', 'deepseek-reasoner')).toEqual({ supported: true, levels: ['low', 'medium', 'high'], source: 'model' });
        expect(resolveThinkingCapability('deepseek', 'deepseek-flash')).toEqual({
            supported: true,
            levels: ['none', 'low', 'high', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('deepseek', 'deepseek-v4-flash')).toEqual({
            supported: true,
            levels: ['none', 'low', 'high', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('deepseek', 'deepseek-chat')).toEqual({ supported: false, levels: [], source: 'model' });
        expect(resolveThinkingCapability('qwen', 'qwen4-max')).toEqual({
            supported: true,
            levels: ['none', 'low', 'high', 'xhigh'],
            source: 'model',
        });
        expect(resolveThinkingCapability('glm', 'glm-5.4')).toEqual({
            supported: true,
            levels: ['low', 'high', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('kimi', 'kimi-k3.1-pro')).toEqual({
            supported: true,
            levels: ['low', 'high', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('minimax', 'MiniMax-M4')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('minimax', 'MiniMax-M3.1-Flash')).toEqual({ supported: true, levels: ['low', 'medium', 'high'], source: 'model' });
        expect(resolveThinkingCapability('minimax-code', 'DeepSeek-Flash')).toEqual({ supported: true, levels: ['none', 'low', 'high', 'max'], source: 'model' });
        expect(resolveThinkingCapability('stepfun', 'step-5')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('volcengine', 'doubao-seed-evolving')).toEqual({
            supported: true,
            levels: ['minimal', 'low', 'medium', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('volcengine-coding', 'ark-code-latest')).toEqual({
            supported: true,
            levels: ['minimal', 'low', 'medium', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('xai', 'grok-4.7')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh'],
            source: 'model',
        });
        expect(resolveThinkingCapability('xai', 'grok-4.3')).toEqual({
            supported: true,
            levels: ['none', 'low', 'medium', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openai', 'glm-5.4')).toEqual({
            supported: true,
            levels: ['low', 'high', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openrouter', 'x-ai/grok-4.7')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openrouter', 'anthropic/claude-sonnet-5-5')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openrouter', 'google/gemini-4-hydrogen')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high', 'xhigh'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openai', 'mistral-large-4-0')).toEqual({
            supported: true,
            levels: ['none', 'low', 'medium', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openai', 'mistral-small-2603')).toEqual({
            supported: true,
            levels: ['none', 'low', 'medium', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('qianfan', 'ernie-light-dt-1.0')).toEqual({
            supported: true,
            levels: ['low', 'high', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('qianfan', 'ernie-5.5-flash-preview')).toEqual({
            supported: true,
            levels: ['low', 'high', 'max'],
            source: 'model',
        });
        expect(resolveThinkingCapability('hunyuan', 'hy4')).toEqual({
            supported: true,
            levels: ['none', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('hunyuan', 'hy3')).toEqual({
            supported: true,
            levels: ['none', 'low', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('mimo', 'mimo-v2.6-pro')).toEqual({
            supported: true,
            levels: ['none', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openai', 'LongCat-2.5')).toEqual({
            supported: true,
            levels: ['none', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('openai', 'LongCat-Flash-Thinking')).toEqual({
            supported: true,
            levels: ['none', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('siliconflow', 'openai/gpt-oss-120b')).toEqual({
            supported: true,
            levels: ['low', 'medium', 'high'],
            source: 'model',
        });
        expect(resolveThinkingCapability('siliconflow', 'THUDM/GLM-Z1-9B-0414')).toEqual({
            supported: false,
            levels: [],
            source: 'model',
        });
    });
});

describe('Gemini 思考参数', () => {
    it('Gemini 2.5 按 token 预算发送', () => {
        expect(geminiThinkingConfig('gemini-2.5-flash', 'low')).toEqual({ thinkingBudget: 1024 });
        expect(geminiThinkingConfig('gemini-2.5-flash', 'medium')).toEqual({ thinkingBudget: 8192 });
        expect(geminiThinkingConfig('gemini-2.5-flash', 'high')).toEqual({ thinkingBudget: 24576 });
    });

    it('Gemini 3 / 4 按模型代际发送 thinkingLevel 并裁剪不支持的档位', () => {
        expect(geminiThinkingConfig('gemini-3-pro', 'low')).toEqual({ thinkingLevel: 'low' });
        expect(geminiThinkingConfig('gemini-3.8-flash', 'minimal')).toEqual({ thinkingLevel: 'minimal' });
        expect(geminiThinkingConfig('gemini-4-hydrogen', 'xhigh')).toEqual({ thinkingLevel: 'xhigh' });
        expect(geminiThinkingConfig('gemini-4-hydrogen', 'minimal')).toEqual({ thinkingLevel: 'low' });
        expect(geminiThinkingConfig('gemini-4-carbon', 'xhigh')).toEqual({ thinkingLevel: 'high' });
    });
});

describe('OpenAI 兼容渠道思考等级适配', () => {
    it('智谱 GLM-5.4 与 Kimi K3.1 不接受 medium 时自动映射为 high', () => {
        expect(normalizeOpenAICompatibleEffort('glm-5.4', 'medium')).toBe('high');
        expect(normalizeOpenAICompatibleEffort('glm-5.4', 'xhigh')).toBe('max');
        expect(normalizeOpenAICompatibleEffort('kimi-k3.1-pro', 'medium')).toBe('high');
        expect(normalizeOpenAICompatibleEffort('doubao-seed-evolving', 'xhigh')).toBe('high');
        expect(normalizeOpenAICompatibleEffort('gpt-6.2-sol', 'xhigh')).toBe('xhigh');
        expect(normalizeOpenAICompatibleEffort('grok-4.7', 'none')).toBe('low');
        expect(normalizeOpenAICompatibleEffort('grok-4.7', 'max')).toBe('xhigh');
        expect(normalizeOpenAICompatibleEffort('grok-4.3', 'none')).toBe('none');
        expect(normalizeOpenAICompatibleEffort('grok-4.3', 'xhigh')).toBe('high');
        expect(normalizeOpenAICompatibleEffort('mistral-large-4-0', 'max')).toBe('high');
        expect(normalizeOpenAICompatibleEffort('ernie-light-dt-1.0', 'medium')).toBe('high');
        expect(normalizeOpenAICompatibleEffort('ernie-5.1', 'xhigh')).toBe('max');
        expect(normalizeOpenAICompatibleEffort('hy4', 'low')).toBe('high');
        expect(normalizeOpenAICompatibleEffort('hy3', 'medium')).toBe('high');
        expect(normalizeOpenAICompatibleEffort('openai/gpt-oss-120b', 'none')).toBe('low');
    });

    it('按渠道端点输出思考开关或 reasoning_effort 参数', () => {
        expect(openAICompatibleThinkingParams('https://api.xiaomimimo.com/v1', 'mimo-v2.6-pro', 'high')).toEqual({
            thinking: { type: 'enabled' },
        });
        expect(openAICompatibleThinkingParams('https://api.xiaomimimo.com/v1', 'mimo-v2.6-pro', 'none')).toEqual({
            thinking: { type: 'disabled' },
        });
        expect(openAICompatibleThinkingParams('https://api.longcat.chat/openai', 'LongCat-2.5', 'high')).toEqual({
            thinking: { type: 'enabled' },
        });
        expect(openAICompatibleThinkingParams('https://openrouter.ai/api/v1', 'xiaomi/mimo-v2.6-pro', 'high')).toEqual({
            reasoning_effort: 'high',
        });
        expect(openAICompatibleThinkingParams('https://tokenhub.tencentmaas.com/v1', 'hy4', 'none')).toEqual({
            reasoning_effort: 'no_think',
        });
        expect(openAICompatibleThinkingParams('https://tokenhub.tencentmaas.com/v1', 'hy3', 'low')).toEqual({
            reasoning_effort: 'low',
        });
        expect(openAICompatibleThinkingParams('https://api.x.ai/v1', 'grok-4.7', 'xhigh')).toEqual({
            reasoning_effort: 'xhigh',
        });
        expect(openAICompatibleThinkingParams('https://api.hunyuan.cloud.tencent.com/v1', 'hy4', 'none')).toEqual({
            reasoning_effort: 'no_think',
        });
        expect(openAICompatibleThinkingParams('https://evil.example/xiaomimimo.com/v1', 'mimo-v2.6-pro', 'high')).toEqual({
            reasoning_effort: 'high',
        });
        expect(openAICompatibleThinkingParams('https://fakexiaomimimo.com/v1', 'mimo-v2.6-pro', 'high')).toEqual({
            reasoning_effort: 'high',
        });
        expect(openAICompatibleThinkingParams('https://evil.example/tencentmaas.com/v1', 'hy4', 'none')).toEqual({
            reasoning_effort: 'none',
        });
    });
});
