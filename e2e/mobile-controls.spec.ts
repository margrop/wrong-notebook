import { enterSelectMode } from './support/flows';
import { test, expect } from './support/fixtures';

/** 手机窄屏基础控件：录题方式文案完整、页头返回与标题同行 */
test.describe('手机端基础控件', () => {
    test.use({ viewport: { width: 375, height: 667 } });

    test('[E2E-M10] 首页手机端 4 个录题入口在 375px 下完整可见且可切换不溢出', async ({ page, scenario }) => {
        test.setTimeout(90000);
        await scenario.login(page);
        await page.goto('/');

        const tabs = page.getByRole('tablist').getByRole('tab');
        await expect(tabs).toHaveCount(4);
        for (let i = 0; i < 4; i++) {
            const tab = tabs.nth(i);
            await expect(tab).toBeVisible();
            const box = await tab.boundingBox();
            expect(box).not.toBeNull();
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(375 + 1);
        }

        const zone = page.getByTestId('mobile-capture-zone');
        await expect(zone).toBeVisible();
        for (const testId of ['mobile-camera-cta', 'mobile-album-cta', 'mobile-archive-options']) {
            const el = page.getByTestId(testId);
            await expect(el).toBeVisible();
            const box = await el.boundingBox();
            expect(box).not.toBeNull();
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(375 + 1);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

        // 切换到文字录入，目标错题本折叠选项保持可用
        await tabs.nth(1).click();
        await expect(page.locator('#question-text')).toBeVisible();
        await expect(page.getByTestId('mobile-archive-options')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

        // 切换到文件导入
        await tabs.nth(2).click();
        await expect(page.getByTestId('file-import-panel')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

        // 切换到手动录入
        await tabs.nth(3).click();
        await expect(page.getByTestId('mobile-capture-zone')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

        // 切回拍照录入
        await tabs.nth(0).click();
        await expect(page.getByTestId('mobile-capture-zone')).toBeVisible();
    });

    test('[E2E-M12] 手机端多选栏保持单行且弹窗不超出视口', async ({ page, scenario }) => {
        test.setTimeout(90000);
        const first = await scenario.item('A');
        const second = await scenario.item('B');
        await scenario.login(page);
        await page.goto(`/notebooks/${scenario.book.id}`);
        await expect(page.getByText(first.questionText!, { exact: false })).toBeVisible({ timeout: 15000 });

        await enterSelectMode(page);
        for (const item of [first, second]) {
            await page.locator('a', { hasText: item.questionText! }).locator('..').getByRole('checkbox').click();
        }

        const bar = page.getByTestId('error-list-selection-bar');
        await expect(bar.getByText('已选 2 项')).toBeVisible();
        const barBox = await bar.boundingBox();
        expect(barBox).not.toBeNull();
        // 375×667 下悬浮栏收敛为单行图标操作，不再折成三行遮住列表
        expect(barBox!.height).toBeLessThan(120);
        const visibleButtons = bar.getByRole('button');
        for (const button of await visibleButtons.all()) {
            const box = await button.boundingBox();
            if (!box) continue;
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width).toBeLessThanOrEqual(375 + 1);
        }

        // 次要操作收进「更多」，批量编辑弹窗可完整滚动且不越出视口
        await bar.getByRole('button', { name: '更多', exact: true }).click();
        await expect(page.getByRole('menuitem', { name: '导出 JSON' })).toBeVisible();
        await expect(page.getByRole('menuitem', { name: '移动到错题本' })).toBeVisible();
        await expect(page.getByRole('menuitem', { name: '批量编辑' })).toBeVisible();
        await page.getByRole('menuitem', { name: '批量编辑' }).click();

        const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: '批量编辑 2 道错题' }) });
        await expect(dialog).toBeVisible();
        const dialogBox = await dialog.boundingBox();
        expect(dialogBox).not.toBeNull();
        expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
        expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(667 + 1);
        expect(dialogBox!.height).toBeLessThanOrEqual(667 * 0.9 + 1);
        await dialog.getByRole('button', { name: '保存修改', exact: true }).scrollIntoViewIfNeeded();
        await expect(dialog.getByRole('button', { name: '保存修改', exact: true })).toBeVisible();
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
