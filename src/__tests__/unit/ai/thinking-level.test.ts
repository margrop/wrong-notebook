import { describe, expect, it } from 'vitest';
import { geminiThinkingConfig, normalizeThinkingLevel, resolveThinkingCapability } from '@/lib/ai/thinking-level';

describe('思考等级配置', () => {
    it('只接受 low / medium / high，其余值按未设置处理', () => {
        expect(normalizeThinkingLevel('low')).toBe('low');
        expect(normalizeThinkingLevel('medium')).toBe('medium');
        expect(normalizeThinkingLevel('high')).toBe('high');
        expect(normalizeThinkingLevel('xhigh')).toBeUndefined();
        expect(normalizeThinkingLevel('')).toBeUndefined();
        expect(normalizeThinkingLevel(undefined)).toBeUndefined();
    });
});

describe('模型思考能力', () => {
    it('Gemini 模型列表的 thinking 字段优先于模型名推断', () => {
        expect(resolveThinkingCapability('gemini', 'gemini-2.0-flash', { id: 'gemini-2.0-flash', thinking: true })).toEqual({ supported: true, source: 'provider' });
        expect(resolveThinkingCapability('gemini', 'gemini-2.5-flash', { id: 'gemini-2.5-flash', thinking: false })).toEqual({ supported: false, source: 'provider' });
    });

    it('Anthropic 模型列表用 capabilities.thinking.supported 反馈', () => {
        expect(resolveThinkingCapability('anthropic', 'claude-sonnet-5-5', {
            id: 'claude-sonnet-5-5',
            capabilities: { thinking: { supported: true } },
        })).toEqual({ supported: true, source: 'provider' });
        expect(resolveThinkingCapability('anthropic', 'claude-haiku-3', {
            id: 'claude-haiku-3',
            capabilities: { thinking: { supported: false } },
        })).toEqual({ supported: false, source: 'provider' });
    });

    it('OpenAI 兼容渠道从 supported_parameters 或 capabilities 读推理能力', () => {
        expect(resolveThinkingCapability('deepseek', 'custom-model', {
            id: 'custom-model',
            supported_parameters: ['temperature', 'reasoning_effort'],
        })).toEqual({ supported: true, source: 'provider' });
        expect(resolveThinkingCapability('deepseek', 'custom-model', {
            id: 'custom-model',
            capabilities: { reasoning: { supported: true } },
        })).toEqual({ supported: true, source: 'provider' });
        expect(resolveThinkingCapability('deepseek', 'custom-model', {
            id: 'custom-model',
            supported_parameters: ['temperature'],
        })).toEqual({ supported: false, source: 'provider' });
    });

    it('没有模型列表反馈时按常见模型名推断', () => {
        expect(resolveThinkingCapability('openai', 'gpt-6.2-sol')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('openai', 'gpt-4o')).toEqual({ supported: false, source: 'model' });
        expect(resolveThinkingCapability('azure', 'o3-mini')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('anthropic', 'claude-sonnet-5-5')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('gemini', 'gemini-4-hydrogen')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('gemini', 'gemini-2.5-flash')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('gemini', 'gemini-2.0-flash')).toEqual({ supported: false, source: 'model' });
        expect(resolveThinkingCapability('deepseek', 'deepseek-reasoner')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('deepseek', 'deepseek-v4-flash')).toEqual({ supported: false, source: 'model' });
        expect(resolveThinkingCapability('qwen', 'qwen4-max')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('glm', 'glm-5.4')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('kimi', 'kimi-k3.1-pro')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('minimax', 'MiniMax-M4')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('minimax', 'MiniMax-M3.1-Flash')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('stepfun', 'step-5')).toEqual({ supported: true, source: 'model' });
        expect(resolveThinkingCapability('volcengine', 'doubao-seed-evolving')).toEqual({ supported: true, source: 'model' });
    });
});

describe('Gemini 思考参数', () => {
    it('Gemini 2.5 按 token 预算发送', () => {
        expect(geminiThinkingConfig('gemini-2.5-flash', 'low')).toEqual({ thinkingBudget: 1024 });
        expect(geminiThinkingConfig('gemini-2.5-flash', 'medium')).toEqual({ thinkingBudget: 8192 });
        expect(geminiThinkingConfig('gemini-2.5-flash', 'high')).toEqual({ thinkingBudget: 24576 });
    });

    it('Gemini 3 起改用 thinkingLevel', () => {
        expect(geminiThinkingConfig('gemini-3-pro', 'low')).toEqual({ thinkingLevel: 'low' });
        expect(geminiThinkingConfig('gemini-3.5-flash', 'high')).toEqual({ thinkingLevel: 'high' });
    });
});
