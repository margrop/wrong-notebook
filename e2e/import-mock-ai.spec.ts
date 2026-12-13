import { resolve } from 'node:path';
import { test, expect } from './support/fixtures';
import { importImage, viewports } from './support/flows';

const MATH_TEST = resolve('src/__tests__/fixtures/images/math_test.png');

for (const profile of viewports) {
    test.describe(profile.name, () => {
        test.use({ viewport: profile.viewport, isMobile: profile.isMobile, hasTouch: profile.hasTouch });
        test('[E2E-M01] 免校对图片导入经过真实模型适配器并持久化', async ({ page, scenario }) => {
            await importImage(page, scenario, false);
        });
    });
}

test('[E2E-M02] 首页拍照与手动输入可预选目标错题本', async ({ page, scenario }) => {
    test.setTimeout(90000);
    const book2 = await scenario.db.subject.create({ data: {
        name: `E2E 第二本 ${scenario.marker}`, stage: 'junior_high', subjectKey: 'math', userId: scenario.user.id,
    } });
    await scenario.login(page);
    await page.goto('/');
    const selector = page.getByTestId('home-target-notebook');
    await expect(selector).toBeVisible();
    await selector.getByRole('combobox').click();
    await page.getByRole('option', { name: book2.name }).click();
    await expect(selector.getByRole('combobox')).toContainText(book2.name);

    await page.getByRole('tab', { name: '文字录入（AI 解析）', exact: true }).click();
    await expect(selector).toBeVisible();
    await expect(selector.getByRole('combobox')).toContainText(book2.name);

    await page.getByRole('tab', { name: '拍照上传', exact: true }).click();
    await page.locator('input[type="file"]').first().setInputFiles(MATH_TEST);
    await expect(page.getByRole('heading', { name: /裁剪|Crop/ })).toBeVisible();
    await page.getByRole('button', { name: /确认|Confirm/ }).click();
    await expect.poll(async () => (await scenario.model()).calls.filter((call) => call.operation === 'analysis').length).toBe(1);
    await expect.poll(async () => scenario.db.errorItem.count({ where: { userId: scenario.user.id } }), { timeout: 30000 }).toBe(1);
    const item = await scenario.db.errorItem.findFirstOrThrow({ where: { userId: scenario.user.id } });
    expect(item.subjectId).toBe(book2.id);
});

test('[E2E-M03] 校对页刷新前提示未保存内容', async ({ page, scenario }) => {
    test.setTimeout(90000);
    await scenario.db.user.update({ where: { id: scenario.user.id }, data: { confirmBeforeImport: true } });
    await scenario.control({ hold: true });
    await scenario.login(page);
    await page.goto('/');
    await page.locator('input[type="file"]').first().setInputFiles(MATH_TEST);
    await expect(page.getByRole('heading', { name: /裁剪|Crop/ })).toBeVisible();
    await page.getByRole('button', { name: /确认|Confirm/ }).click();
    await expect.poll(async () => (await scenario.model()).calls.filter((call) => call.operation === 'analysis').length).toBe(1);
    await scenario.control({ hold: false });
    await page.getByTestId('pending-import-task').getByRole('button', { name: '继续校对' }).click();
    await expect(page.getByRole('heading', { level: 2 })).toContainText(/校对|Review/);

    let prompted = false;
    page.on('dialog', async (dialog) => {
        if (dialog.type() === 'beforeunload') prompted = true;
        await dialog.accept();
    });
    await page.reload();
    await expect.poll(() => prompted).toBe(true);
    await expect(page).toHaveURL(/\/import-tasks\/[a-f0-9]+$/);
});
