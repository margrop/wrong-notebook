import { test, expect, type Page } from './support/fixtures';
import { importImage } from './support/flows';
import { ADMIN_PASSWORD } from './helpers';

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

test('平板竖屏顶部 7 个导航入口、设置页签与筛选行均可达且不截断', async ({ page, scenario }) => {
    test.setTimeout(90000);
    await loginAdmin(page);
    for (const viewport of tabletViewports) {
        await page.setViewportSize(viewport);
        await page.goto('/');
        const topNav = page.locator('header nav');
        await expect(topNav).toBeVisible();
        const navLinks = topNav.locator('a');
        await expect(navLinks).toHaveCount(7);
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
        expect(await tabsList.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        const tabs = dialog.getByRole('tab');
        await expect(tabs).toHaveCount(7);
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
        const filters = page.getByTestId('error-list-filters');
        await expect(filters).toBeVisible();
        const filterRow = filters.locator(':scope > div').first();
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
