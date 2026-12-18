import { resolve } from 'node:path';
import { test, expect, type Page } from './support/fixtures';
import { importImage, openExamCreateDrawer } from './support/flows';
import { ADMIN_PASSWORD } from './helpers';

const PAGE_PHOTO = resolve('src/__tests__/fixtures/images/multi-question-page.jpg');

const tabletViewports = [
    { width: 768, height: 1024 },
    { width: 820, height: 1180 },
];

async function loginAdmin(page: Page) {
    const { csrfToken } = await (await page.request.get('/api/auth/csrf')).json();
    const response = await page.request.post('/api/auth/callback/credentials', { form: {
        csrfToken, email: 'admin@localhost', password: ADMIN_PASSWORD, json: 'true',
    } });
    expect(response.ok()).toBeTruthy();
}

test.use({ viewport: { width: 768, height: 1024 } });

test('平板竖屏顶部导航入口、设置页签与筛选行均可达且不截断', async ({ page, scenario }) => {
    test.setTimeout(90000);
    await loginAdmin(page);
    for (const viewport of tabletViewports) {
        await page.setViewportSize(viewport);
        await page.goto('/');
        const topNav = page.locator('header nav');
        await expect(topNav).toBeVisible();
        const navLinks = topNav.locator('a');
        await expect(navLinks).toHaveCount(2);
        for (const link of await navLinks.all()) {
            await expect(link).toBeVisible();
            const box = await link.boundingBox();
            expect(box).not.toBeNull();
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
        }
        expect(await topNav.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        await expect(page.locator('nav.pb-safe')).toBeHidden();

        await page.getByRole('button', { name: '设置', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        const tabsList = dialog.getByRole('tablist');
        await expect(tabsList).toBeVisible();
        expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        expect(await tabsList.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        const tabs = dialog.getByRole('tab');
        await expect(tabs).toHaveCount(8);
        for (const tab of await tabs.all()) {
            await expect(tab).toBeVisible();
            const box = await tab.boundingBox();
            expect(box).not.toBeNull();
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
        }
        await tabs.last().click();
        await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
        await tabs.first().click();
        await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
        await page.keyboard.press('Escape');
        await expect(dialog).not.toBeVisible();
    }

    await scenario.login(page);
    for (const viewport of tabletViewports) {
        await page.setViewportSize(viewport);
        await page.goto(`/notebooks/${scenario.book.id}`);
        await expect(page.getByRole('heading', { name: scenario.book.name })).toBeVisible({ timeout: 15000 });
        const studentNav = page.locator('header nav a');
        await expect(studentNav).toHaveCount(3);
        await page.getByTestId('desktop-filters-toggle').click();
        const filters = page.getByTestId('error-list-filters');
        await expect(filters).toBeVisible();
        const filterRow = filters.locator('.flex-wrap').first();
        expect(await filterRow.evaluate((element) => getComputedStyle(element).flexWrap)).toBe('wrap');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
});

test('平板竖屏校对页可在编辑与预览之间切换，桌面仍双栏并排', async ({ page, scenario }) => {
    test.setTimeout(90000);
    await importImage(page, scenario, true, async (page) => {
        const toggle = page.getByRole('tablist', { name: '编辑与预览切换' });
        const editPane = page.locator('#correction-edit-pane');
        const previewPane = page.locator('#correction-preview-pane');
        for (const viewport of tabletViewports) {
            await page.setViewportSize(viewport);
            await expect(toggle).toBeVisible();
            await expect(editPane).toBeVisible();
            await expect(previewPane).toBeHidden();

            await toggle.getByRole('tab', { name: '预览' }).click();
            await expect(previewPane).toBeVisible();
            await expect(editPane).toBeHidden();

            await toggle.getByRole('tab', { name: '编辑' }).click();
            await expect(editPane).toBeVisible();
            await expect(previewPane).toBeHidden();
        }

        await page.setViewportSize({ width: 1280, height: 900 });
        await expect(toggle).toBeHidden();
        await expect(editPane).toBeVisible();
        await expect(previewPane).toBeVisible();
        await page.setViewportSize({ width: 768, height: 1024 });
        await expect(toggle).toBeVisible();
    });
});

test('平板竖屏管理员用户表用卡片完整展示操作，宽屏表格可横向滚动', async ({ page }) => {
    test.setTimeout(60000);
    await loginAdmin(page);
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: '管理员仪表盘' })).toBeVisible();
    await expect(page.getByTestId('admin-user-cards')).toBeVisible();
    await expect(page.getByTestId('admin-user-table')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const cards = page.getByTestId('admin-user-cards');
    await cards.locator(':scope > div > div > div').first().click();
    await expect(cards.getByRole('button', { name: '查看详情' }).first()).toBeVisible();

    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(page.getByTestId('admin-user-table')).toBeVisible();
    const tableContainer = page.getByTestId('admin-user-table');
    expect(await tableContainer.evaluate((element) => getComputedStyle(element).overflowX)).toBe('auto');
    await expect(tableContainer.getByRole('button', { name: '查看详情' }).first()).toBeVisible();
});

test('平板横屏多题拍照预览左图右题同屏对照', async ({ page, scenario }) => {
    test.setTimeout(90000);
    await scenario.control({ distinctAnalysis: true });
    await scenario.login(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto(`/notebooks/${scenario.book.id}/add`);
    await page.locator('input[type="file"]').first().setInputFiles(PAGE_PHOTO);
    await page.getByRole('button', { name: '自动分题' }).click();
    await expect(page.getByText(/AI 自动找出每道题及其位置/)).toBeVisible();
    await page.getByRole('button', { name: '自动识别题目' }).click();
    await expect(page).toHaveURL(/\/import-batches\/[a-f0-9]+$/);
    await expect(page.getByTestId('draft-summary')).toHaveText(/识别出 3 题/, { timeout: 20000 });
    const overview = page.getByTestId('page-image-overview').first();
    const list = page.getByTestId('draft-list');
    const overviewBox = await overview.boundingBox();
    const listBox = await list.boundingBox();
    expect(overviewBox).not.toBeNull();
    expect(listBox).not.toBeNull();
    expect(overviewBox!.x + overviewBox!.width).toBeLessThan(listBox!.x);
    expect(Math.abs(overviewBox!.y - listBox!.y)).toBeLessThan(24);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('平板组卷抽屉占满视口并可点击遮罩关闭', async ({ page, scenario }) => {
    test.setTimeout(90000);
    await scenario.login(page);
    for (const viewport of tabletViewports) {
        await page.setViewportSize(viewport);
        await openExamCreateDrawer(page, scenario.book.id);
        const drawer = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '生成试卷' }) });
        await expect(drawer).toBeVisible({ timeout: 15000 });
        // 等待 zoom-in-95 入场动画结束，再测量占满视口的高度
        await page.waitForTimeout(300);
        const box = await drawer.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(viewport.height - 2);

        const scroll = page.getByTestId('exam-drawer-scroll');
        const paddingBottom = await scroll.evaluate((element) => parseFloat(getComputedStyle(element).paddingBottom));
        expect(paddingBottom).toBeGreaterThanOrEqual(16);

        await page.mouse.click(50, Math.floor(viewport.height / 2));
        await expect(drawer).toBeHidden({ timeout: 5000 });
    }
});

test('平板弹窗关闭按钮热区不小于 36×36px', async ({ page, scenario }) => {
    test.setTimeout(90000);
    await scenario.login(page);
    for (const viewport of tabletViewports) {
        await page.setViewportSize(viewport);
        await page.goto('/notebooks');
        await page.getByRole('button', { name: '设置', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible({ timeout: 5000 });
        // 等待入场动画结束，热区按最终尺寸计算
        await page.waitForTimeout(300);
        const close = dialog.getByRole('button', { name: 'Close' });
        const box = await close.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThanOrEqual(36);
        expect(box!.height).toBeGreaterThanOrEqual(36);
        await close.click();
        await expect(dialog).toBeHidden({ timeout: 5000 });
    }
});

test.describe('平板触屏上传入口', () => {
    test.use({ hasTouch: true, isMobile: true });

    test('触屏保留拍照入口且拖拽区收紧，横屏裁剪弹窗放宽', async ({ page, scenario }) => {
        test.setTimeout(90000);
        await scenario.login(page);
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.goto('/');
        expect(await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches)).toBe(true);
        await expect(page.getByTestId('image-sources')).toBeVisible();
        const dragBox = await page.getByTestId('drag-drop-area').boundingBox();
        expect(dragBox).not.toBeNull();
        expect(dragBox!.height).toBeLessThanOrEqual(220);

        await page.setViewportSize({ width: 1180, height: 820 });
        await page.goto('/');
        const fileInput = page.locator('[data-testid="file-input"]');
        await expect(fileInput).toHaveCount(1);
        await fileInput.setInputFiles(PAGE_PHOTO);
        await expect(page.getByRole('heading', { name: /裁剪|Crop/ })).toBeVisible({ timeout: 30000 });
        await page.waitForTimeout(300);
        const dialogBox = await page.getByRole('dialog').boundingBox();
        expect(dialogBox).not.toBeNull();
        expect(dialogBox!.width).toBeGreaterThanOrEqual(900);
        expect(dialogBox!.width).toBeLessThanOrEqual(1180 - 32);
    });
});
