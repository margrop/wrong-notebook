import { test, expect } from './support/fixtures';

/** 未登录也能打开的使用协议页：正文标题与语言随 localStorage 中的 app-language 切换 */
test('未登录访问使用协议页，标题随界面语言切换', async ({ page, scenario }) => {
    await page.goto('/eula');
    await expect(page.getByRole('heading', { name: '错题本使用协议（管理员）' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: /数据收集/ })).toBeVisible();

    await page.evaluate(() => localStorage.setItem('app-language', 'en'));
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Wrong Notebook Administrator Agreement' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: /Data collection/ })).toBeVisible();

    await page.evaluate(() => localStorage.setItem('app-language', 'zh'));
    await page.reload();
    await expect(page.getByRole('heading', { name: '错题本使用协议（管理员）' })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('heading', { name: /数据收集/ })).toBeVisible();

    expect(scenario.violations).toEqual([]);
});
