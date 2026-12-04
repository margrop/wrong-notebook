// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pagination } from '@/components/ui/pagination';
import { LanguageProvider } from '@/contexts/LanguageContext';

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
});

async function renderPagination(page: number, onPageChange: (page: number) => void) {
    await act(async () => root.render(
        <LanguageProvider>
            <Pagination page={page} totalPages={10} total={180} pageSize={18} onPageChange={onPageChange} />
        </LanguageProvider>,
    ));
}

function changeInputValue(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Pagination 跳页', () => {
    it('页码超过可见数量时显示跳页输入，当前页同步', async () => {
        await renderPagination(3, vi.fn());
        const input = container.querySelector<HTMLInputElement>('input[type="number"]');
        expect(input).not.toBeNull();
        expect(input?.value).toBe('3');
    });

    it('输入页码后点跳转，回调收到夹紧后的页码', async () => {
        const onPageChange = vi.fn();
        await renderPagination(3, onPageChange);
        const input = container.querySelector<HTMLInputElement>('input[type="number"]')!;
        await act(async () => changeInputValue(input, '7'));
        const goButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('跳转'));
        expect(goButton).toBeDefined();
        await act(async () => goButton!.click());
        expect(onPageChange).toHaveBeenCalledWith(7);
    });

    it('输入超出末页时跳到末页', async () => {
        const onPageChange = vi.fn();
        await renderPagination(2, onPageChange);
        const input = container.querySelector<HTMLInputElement>('input[type="number"]')!;
        await act(async () => changeInputValue(input, '99'));
        const goButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('跳转'));
        await act(async () => goButton!.click());
        expect(onPageChange).toHaveBeenCalledWith(10);
    });
});
