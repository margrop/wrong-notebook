import { test, expect } from './support/fixtures';
import { ADMIN_PASSWORD } from './helpers';

test('Admin can set and persist the OpenAI thinking level', async ({ page }) => {
    test.setTimeout(60000);

    // 1. 登录管理员
    await page.goto('/login');
    await page.locator('input[name="email"]').fill('admin@localhost');
    await page.locator('input[name="password"]').fill(ADMIN_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/admin', { timeout: 15000 });

    // 2. 打开设置并切到 AI 提供商
    await page.getByRole('button', { name: '设置' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await dialog.getByRole('tab', { name: /AI Provider|AI 提供商/ }).click();

    // 3. 确认 OpenAI 提供商（对话框内第一个下拉即渠道选择）
    await expect(dialog.locator('button[role="combobox"]').first()).toHaveText(/OpenAI/);

    // 4. 当前实例的模型名改为 gpt-5.1；按模型名推断支持思考档位
    const modelInput = dialog.locator('input[placeholder="gpt-6.2-sol"]');
    await modelInput.fill('gpt-5.1');

    // 5. 思考等级下拉选择「极高」；按字段标签定位，AI tab 下方还有语音朗读的下拉
    const thinkingTrigger = dialog
        .locator('label', { hasText: /^(思考等级|Thinking level)$/ })
        .locator('xpath=following-sibling::button[@role="combobox"]');
    await thinkingTrigger.click();
    await expect(page.getByRole('option', { name: /^(高（|High \()/ })).toBeVisible();
    await page.getByRole('option', { name: /^(极高|Extra high)/ }).click();

    // 6. 保存并等待 POST /api/settings 成功
    const savedResponse = page.waitForResponse((response) => response.url().endsWith('/api/settings') && response.request().method() === 'POST');
    await page.getByRole('button', { name: /保存 AI 设置|Save AI Settings/ }).click();
    expect((await savedResponse).ok()).toBeTruthy();

    // 7. 刷新后重新打开设置/AI 提供商，验证模型与思考等级均已持久化
    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: '设置' }).click();
    const reopened = page.getByRole('dialog');
    await expect(reopened).toBeVisible({ timeout: 5000 });
    await reopened.getByRole('tab', { name: /AI Provider|AI 提供商/ }).click();

    await expect(reopened.locator('input[placeholder="gpt-6.2-sol"]')).toHaveValue('gpt-5.1');
    const reopenedThinking = reopened
        .locator('label', { hasText: /^(思考等级|Thinking level)$/ })
        .locator('xpath=following-sibling::button[@role="combobox"]');
    await expect(reopenedThinking).toContainText(/^(极高|Extra high)/);
});
