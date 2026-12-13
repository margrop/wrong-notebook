import { test, expect } from './support/fixtures';
import { ADMIN_PASSWORD } from './helpers';

/**
 * 管理员集中创建孩子账户并切换到该账户查看；学生账户仍只看到自己的数据。
 */
test('Admin can create a child account and switch to it', async ({ page, scenario }) => {
    test.setTimeout(90000);

    await page.goto('/login');
    await page.locator('input[name="email"]').fill('admin@localhost');
    await page.locator('input[name="password"]').fill(ADMIN_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/admin', { timeout: 15000 });

    await page.getByRole('button', { name: /设置|Settings/ }).click();
    const settingsDialog = page.getByRole('dialog');
    await expect(settingsDialog).toBeVisible({ timeout: 5000 });

    await settingsDialog.getByRole('tab', { name: /用户管理|User Management/ }).click();
    await settingsDialog.getByRole('button', { name: /新建孩子账户|Create student account/ }).click();

    const createDialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /新建孩子账户|Create student account/ }) });
    await expect(createDialog).toBeVisible({ timeout: 5000 });

    const childEmail = `child-${scenario.id}@example.test`;
    await createDialog.getByLabel(/姓名|Name/).fill('E2E 孩子');
    await createDialog.getByLabel(/邮箱|Email/).fill(childEmail);
    await createDialog.getByLabel(/密码|Password/).fill('child-pass-123');
    await createDialog.getByRole('button', { name: /创建账户|Create account/ }).click();

    await expect(createDialog).toBeHidden({ timeout: 10000 });
    const userRow = settingsDialog.locator('tr', { hasText: childEmail });
    await expect(userRow).toBeVisible({ timeout: 10000 });

    // 预置 AI 授权，避免首次切换时弹出授权对话框遮挡后续操作
    await scenario.db.user.updateMany({ where: { email: childEmail }, data: { aiDataConsentAt: new Date() } });

    await userRow.getByTitle(/切换到该账户|Switch to this account/).click();
    await expect(page).toHaveURL(/\/notebooks(?:\?|$)/, { timeout: 15000 });
    await expect(page.getByText(/正在以 E2E 孩子 的身份查看|Viewing as E2E 孩子/)).toBeVisible({ timeout: 10000 });

    // 首次以新学生账号查看会要求同意 AI 数据授权；同意后继续验证退出查看
    const consentDialog = page.getByRole('dialog').filter({ hasText: /AI 数据授权|AI Data Consent/ });
    if (await consentDialog.isVisible().catch(() => false)) {
        await consentDialog.getByRole('button', { name: /同意并继续|Agree/ }).click();
    }

    await page.getByRole('button', { name: /退出查看|Exit view/ }).click();
    await page.waitForLoadState('networkidle');
});
