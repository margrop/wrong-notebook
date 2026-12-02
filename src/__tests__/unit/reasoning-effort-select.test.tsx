// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { ReasoningEffortSelect } from '@/components/settings/reasoning-effort-select';
import { ModelSelector } from '@/components/ui/model-selector';

const post = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-client', () => ({ apiClient: { post } }));

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

describe('思考等级选择', () => {
    it('只展示模型反馈的等级和默认档', async () => {
        const onChange = vi.fn();
        await act(async () => root.render(
            <LanguageProvider><ReasoningEffortSelect value="high" levels={['low', 'high']} onChange={onChange} /></LanguageProvider>,
        ));
        const select = container.querySelector('select')!;
        expect([...select.options].map((option) => option.value)).toEqual(['default', 'low', 'high']);
        expect(select.value).toBe('high');
        await act(async () => {
            select.value = 'low';
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(onChange).toHaveBeenCalledWith('low');
    });

    it('未配置且没有模型等级时显示默认未设置', async () => {
        await act(async () => root.render(
            <LanguageProvider><ReasoningEffortSelect levels={[]} onChange={vi.fn()} /></LanguageProvider>,
        ));
        const select = container.querySelector('select')!;
        expect(select.value).toBe('default');
        expect(select.selectedOptions[0].textContent).toBe('默认（未设置）');
        expect(select.disabled).toBe(true);
    });

    it('列表未返回已保存的等级时仍显示原值，并允许恢复默认', async () => {
        const onChange = vi.fn();
        await act(async () => root.render(
            <LanguageProvider><ReasoningEffortSelect value="max" levels={['low']} onChange={onChange} /></LanguageProvider>,
        ));
        const select = container.querySelector('select')!;
        expect(select.value).toBe('max');
        expect(select.selectedOptions[0].disabled).toBe(true);
        expect(onChange).not.toHaveBeenCalled();
        await act(async () => {
            select.value = 'default';
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        expect(onChange).toHaveBeenCalledWith('default');
    });

    it('进入渠道设置就显示保存值，刷新模型列表后补齐可选等级', async () => {
        post.mockResolvedValueOnce({ models: [
            { id: 'reasoner', name: 'Reasoner', reasoningLevels: ['low', 'high'] },
        ] });
        const onReasoningEffortChange = vi.fn();
        await act(async () => root.render(
            <LanguageProvider>
                <ModelSelector provider="deepseek" apiKey="test-key" currentModel="reasoner"
                    reasoningEffort="high" onReasoningEffortChange={onReasoningEffortChange} onModelChange={vi.fn()} />
            </LanguageProvider>,
        ));
        const select = container.querySelector('select')!;
        expect(select.value).toBe('high');
        expect([...select.options].map(option => option.value)).toEqual(['default', 'high']);
        expect(post).not.toHaveBeenCalled();
        await act(async () => container.querySelector('button')!.click());
        expect(select.value).toBe('high');
        expect([...select.options].map(option => option.value)).toEqual(['default', 'low', 'high']);
        expect(select.selectedOptions[0].disabled).toBe(false);
        expect(onReasoningEffortChange).not.toHaveBeenCalled();
    });
});
