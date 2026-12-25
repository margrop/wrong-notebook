import { test, expect } from './support/fixtures';
import { openSettings } from './support/flows';

/**
 * 移动端视口（390×844）核心主流程回归（#383）：
 * 覆盖登录、首页录题入口、错题浏览、复习页、试卷页及设置主题切换，
 * 并校验关键页面在窄屏下无横向溢出。
 */
test.describe('移动端视口核心主流程回归 (390×844)', () => {
    test('[E2E-MOB-01] 登录、首页录题、错题浏览、复习、试卷与设置主题切换在 390×844 下完整可用', async ({ page, scenario }) => {
        test.setTimeout(90000);
        const item = await scenario.item('移动端回归错题');

        // 1. 登录并进入首页，校验录题入口可见且无横向溢出
        await scenario.login(page);
        await page.goto('/');
        await expect(page.getByTestId('mobile-capture-zone')).toBeVisible({ timeout: 15000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

        // 2. 进入错题本列表并浏览错题
        await page.goto('/notebooks');
        await expect(page.getByText(scenario.book.name, { exact: true }).first()).toBeVisible({ timeout: 15000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

        await page.goto(`/notebooks/${scenario.book.id}`);
        await expect(page.getByText(item.questionText!, { exact: false })).toBeVisible({ timeout: 15000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

        // 3. 进入今日复习页
        await page.goto('/review');
        await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

        // 4. 进入试卷页
        await page.goto('/exams');
        await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15000 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

        // 5. 打开设置并切换主题
        await page.goto('/');
        const settings = await openSettings(page, '外观与通用');
        const darkButton = settings.getByRole('button', { name: /深色|Dark/ }).first();
        if (await darkButton.isVisible()) {
            await darkButton.click();
            await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);
        }
    });
});
