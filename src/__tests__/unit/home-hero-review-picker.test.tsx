// @vitest-environment jsdom
/**
 * 首页待复习选本框单元测试（#389）
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';
import type { Notebook } from '@/types/api';

const viewAsMocks = vi.hoisted(() => ({
    viewingAs: null as { id: string; name: string | null; email: string } | null,
}));

vi.mock('next-auth/react', () => ({
    useSession: () => ({ data: { user: { name: '小明', email: 'admin@example.test' } } }),
}));

vi.mock('@/contexts/AdminViewAsContext', () => ({
    useAdminViewAs: () => ({
        viewingAs: viewAsMocks.viewingAs,
    }),
}));

import { HomeHero } from '@/components/home-hero';

let container: HTMLDivElement;
let root: Root;

const makeNotebook = (id: string, name: string, count: number): Notebook => ({
    id,
    name,
    userId: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    _count: { errorItems: count },
});

beforeEach(() => {
    viewAsMocks.viewingAs = null;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
});

describe('HomeHero 多错题本待复习选本引导 (#389)', () => {
    it('存在多个错题本时点击今日待复习弹出选本框并列出直达复习链接', async () => {
        const notebooks = [
            makeNotebook('nb-math', '初二数学', 12),
            makeNotebook('nb-eng', '初二英语', 5),
        ];

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <HomeHero notebookCount={2} itemCount={17} dueCount={4} notebooks={notebooks} />
                </LanguageProvider>,
            );
        });

        const trigger = container.querySelector<HTMLButtonElement>('[data-testid="home-due-review-trigger"]');
        expect(trigger).not.toBeNull();

        await act(async () => {
            trigger!.click();
        });

        const dialog = document.body.querySelector('[data-testid="home-review-picker-dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.textContent).toContain('初二数学');
        expect(dialog?.textContent).toContain('初二英语');
        expect(dialog?.querySelector('a[href="/notebooks/nb-math/study?mode=review"]')).not.toBeNull();
        expect(dialog?.querySelector('a[href="/notebooks/nb-eng/study?mode=review"]')).not.toBeNull();
    });

    it('仅有 1 个错题本时直接渲染跳转该本复习的链接', async () => {
        const notebooks = [makeNotebook('nb-only', '高一物理', 8)];

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <HomeHero notebookCount={1} itemCount={8} dueCount={2} notebooks={notebooks} />
                </LanguageProvider>,
            );
        });

        const link = container.querySelector<HTMLAnchorElement>('a[data-testid="home-due-review-trigger"]');
        expect(link).not.toBeNull();
        expect(link?.getAttribute('href')).toBe('/notebooks/nb-only/study?mode=review');
    });

    it('管理员切换查看学生账号后，欢迎语优先显示被查看学生姓名而非管理员姓名 (#434)', async () => {
        viewAsMocks.viewingAs = { id: 'stu-1', name: '小红', email: 'xiaohong@example.test' };

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <HomeHero notebookCount={1} itemCount={3} dueCount={1} />
                </LanguageProvider>,
            );
        });

        const heading = container.querySelector('h1');
        expect(heading?.textContent).toContain('小红');
        expect(heading?.textContent).not.toContain('小明');
    });

    it('被查看学生无姓名时回退显示其邮箱 (#434)', async () => {
        viewAsMocks.viewingAs = { id: 'stu-2', name: null, email: 'student2@example.test' };

        await act(async () => {
            root.render(
                <LanguageProvider>
                    <HomeHero notebookCount={0} itemCount={0} dueCount={0} />
                </LanguageProvider>,
            );
        });

        const heading = container.querySelector('h1');
        expect(heading?.textContent).toContain('student2@example.test');
        expect(heading?.textContent).not.toContain('小明');
    });
});
