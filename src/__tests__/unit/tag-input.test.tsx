// @vitest-environment jsdom
/**
 * TagInput 与 ProgressFeedback 取消能力单元测试（#388）
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
}));

vi.mock('@/lib/api-client', () => ({
    apiClient: { get: mocks.get },
}));
vi.mock('@/lib/frontend-logger', () => ({
    frontendLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { TagInput } from '@/components/tag-input';
import { ProgressFeedback } from '@/components/ui/progress-feedback';

let container: HTMLDivElement;
let root: Root;

function setInputValue(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    vi.useFakeTimers();
    mocks.get.mockResolvedValue({ suggestions: ['二次函数', '勾股定理'] });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    vi.useRealTimers();
    await act(async () => root.unmount());
    container.remove();
});

describe('TagInput (#388)', () => {
    it('聚焦时主动拉取当前学科常用标签供点选', async () => {
        const onChange = vi.fn();
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <TagInput value={[]} onChange={onChange} subject="math" gradeStage="junior_high" />
                </LanguageProvider>,
            );
        });

        const input = container.querySelector<HTMLInputElement>('input')!;
        await act(async () => {
            input.focus();
            await Promise.resolve();
        });

        expect(mocks.get).toHaveBeenCalledWith('/api/tags/suggestions?q=&subject=math&stage=junior_high');
        expect(container.querySelector('[data-testid="tag-input-suggestions"]')?.textContent).toContain('二次函数');
    });

    it('输入有 200ms 防抖、显式添加按钮可用、中文输入法组合态按回车不误创建标签', async () => {
        const onChange = vi.fn();
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <TagInput value={[]} onChange={onChange} />
                </LanguageProvider>,
            );
        });

        const input = container.querySelector<HTMLInputElement>('input')!;
        await act(async () => {
            setInputValue(input, '数');
        });
        expect(mocks.get).not.toHaveBeenCalled();

        await act(async () => {
            vi.advanceTimersByTime(200);
            await Promise.resolve();
        });
        expect(mocks.get).toHaveBeenCalledTimes(1);

        // 中文输入法组合态按 Enter 不触发添加
        await act(async () => {
            const composingEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true });
            input.dispatchEvent(composingEvent);
        });
        expect(onChange).not.toHaveBeenCalled();

        // 点击显式添加按钮成功添加标签
        const addBtn = container.querySelector<HTMLButtonElement>('[data-testid="tag-input-add-button"]');
        expect(addBtn).not.toBeNull();
        await act(async () => {
            addBtn!.click();
        });
        expect(onChange).toHaveBeenCalledWith(['数']);
    });
});

describe('ProgressFeedback 取消按钮 (#388)', () => {
    it('传入 onCancel 时显示取消按钮并触发回调', async () => {
        const onCancel = vi.fn();
        await act(async () => {
            root.render(
                <LanguageProvider>
                    <ProgressFeedback status="analyzing" onCancel={onCancel} />
                </LanguageProvider>,
            );
        });

        const cancelBtn = container.querySelector<HTMLButtonElement>('[data-testid="progress-cancel-button"]');
        expect(cancelBtn).not.toBeNull();
        await act(async () => {
            cancelBtn!.click();
        });
        expect(onCancel).toHaveBeenCalledTimes(1);
    });
});
