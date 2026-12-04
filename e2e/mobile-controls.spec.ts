import { test, expect } from './support/fixtures';

/** 手机窄屏基础控件：录题方式文案完整、页头返回与标题同行 */
test.describe('手机端基础控件', () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test('[E2E-M10] 首页 4 个录题方式在 375px 下文案不截断', async ({ page, scenario }) => {
        test.setTimeout(90000);
        await scenario.login(page);
        await page.goto('/');

        const tabs = page.getByRole('tab');
        await expect(tabs).toHaveCount(4);
        for (const tab of await tabs.all()) {
            const box = await tab.boundingBox();
            expect(box).not.toBeNull();
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(375);
            const label = tab.locator('span').last();
            expect(await label.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        }
        await expect(page.getByRole('tab', { name: '拍照上传' })).toBeVisible();
        await expect(page.getByRole('tab', { name: '导入题库文件' })).toBeVisible();
    });

    test('[E2E-M11] 子页面页头在手机端返回按钮与标题同行', async ({ page, scenario }) => {
        test.setTimeout(90000);
        await scenario.login(page);
        await page.goto(`/notebooks/${scenario.book.id}`);
        const heading = page.getByRole('heading', { name: scenario.book.name });
        const back = page.getByRole('button', { name: '返回', exact: true });
        await expect(heading).toBeVisible({ timeout: 15000 });
        await expect(back).toBeVisible();

        const headingBox = await heading.boundingBox();
        const backBox = await back.boundingBox();
        expect(headingBox).not.toBeNull();
        expect(backBox).not.toBeNull();
        // 两者处于同一行：中心高度接近，返回按钮在标题左侧
        expect(Math.abs((headingBox!.y + headingBox!.height / 2) - (backBox!.y + backBox!.height / 2))).toBeLessThan(20);
        expect(headingBox!.x).toBeGreaterThan(backBox!.x + backBox!.width - 1);
    });
});
