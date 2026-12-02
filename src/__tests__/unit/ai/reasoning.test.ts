import { describe, expect, it } from 'vitest';
import { extractReasoningLevels, isReasoningEffort, normalizeReasoningLevels } from '@/lib/ai/reasoning';

describe('思考等级模型元数据', () => {
    it('统一别名、去重并按从低到高排序', () => {
        expect(normalizeReasoningLevels(['MAX', 'off', 'high', 'low', 'high', 'unknown']))
            .toEqual(['none', 'low', 'high', 'max']);
        expect(normalizeReasoningLevels(['medium', 'minimal', 'x-high']))
            .toEqual(['minimal', 'medium', 'xhigh']);
    });

    it.each([
        { supported_reasoning_efforts: ['low', 'high'] },
        { supportedReasoningEfforts: ['low', 'high'] },
        { reasoning: { efforts: ['low', 'high'] } },
        { capabilities: { thinking: { supported_levels: ['low', 'high'] } } },
        { thinkingConfig: { thinkingLevel: ['LOW', 'HIGH'] } },
    ])('读取常见模型列表字段 %#', (metadata) => {
        expect(extractReasoningLevels(metadata)).toEqual(['low', 'high']);
    });

    it('未反馈等级时不按模型名或参数名猜测', () => {
        expect(extractReasoningLevels({ id: 'deepseek-reasoner', supported_parameters: ['reasoning_effort'] })).toEqual([]);
        expect(extractReasoningLevels({ id: 'gpt-5', context_length: 128000 })).toEqual([]);
        expect(extractReasoningLevels(undefined)).toEqual([]);
    });

    it('校验配置值并拒绝未知值', () => {
        expect(isReasoningEffort('default')).toBe(true);
        expect(isReasoningEffort('medium')).toBe(true);
        expect(isReasoningEffort('unlimited')).toBe(false);
        expect(isReasoningEffort(1)).toBe(false);
    });
});
