import { compareSync } from 'bcryptjs';
import { test, expect } from './support/fixtures';
import { ADMIN_PASSWORD } from './helpers';

/**
 * 管理员用户管理：查看用户详情、修改角色、重置密码、保存 AI 每日次数；
 * 普通用户访问 /admin 会被重定向回首页。
 */
test('Admin can manage user roles and reset passwords', async ({ page, scenario }) => {
    test.setTimeout(120000);

    await scenario.item();

    // 1. 管理员登录，进入看板
    await page.goto('/login');
    await page.locator('input[name="email"]').fill('admin@localhost');
    await page.locator('input[name="password"]').fill(ADMIN_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/admin', { timeout: 15000 });
    await expect(page.getByRole('heading', { name: /管理员仪表盘|Admin Dashboard/ })).toBeVisible({ timeout: 10000 });

    // 2. 在用户列表中找到目标用户并查看详情
    const table = page.getByTestId('admin-user-table');
    const userRow = table.locator('tr', { hasText: scenario.user.email });
    await expect(userRow).toBeVisible({ timeout: 10000 });
    await userRow.getByTitle(/查看详情|View Detail/).click();
    await page.waitForURL((url) => url.pathname === `/admin/user/${scenario.user.id}`, { timeout: 15000 });

    await expect(page.getByRole('heading', { name: scenario.user.name ?? scenario.user.email })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(scenario.user.email)).toBeVisible();

    // 3. 断言错题本数与错题数卡片
    const notebookCard = page.locator('[data-slot="card"]').filter({ has: page.getByText(/^(错题本|Notebooks)$/) });
    await expect(notebookCard.getByText('1', { exact: true })).toBeVisible();
    const errorCard = page.locator('[data-slot="card"]').filter({ has: page.getByText(/^(错题|Errors)$/) });
    await expect(errorCard.getByText('1', { exact: true })).toBeVisible();

    // 4. 返回看板并打开设置中的用户管理
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: /管理员仪表盘|Admin Dashboard/ })).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: /设置|Settings/ }).click();
    const settingsDialog = page.getByRole('dialog');
    await expect(settingsDialog).toBeVisible({ timeout: 5000 });
    await settingsDialog.getByRole('tab', { name: /用户管理|User Management/ }).click();

    const managedRow = settingsDialog.locator('tr', { hasText: scenario.user.email });
    await expect(managedRow).toBeVisible({ timeout: 10000 });

    // 5. 把目标用户角色改为管理员
    const roleResponse = page.waitForResponse((response) =>
        response.url().includes(`/api/admin/users/${scenario.user.id}`) && response.request().method() === 'PATCH');
    await managedRow.getByTestId('admin-role-select').click();
    await page.getByRole('option', { name: /^(管理员|Admin)$/ }).click();
    expect((await roleResponse).ok()).toBeTruthy();
    await expect(managedRow.getByTestId('admin-role-select')).toContainText(/管理员|Admin/, { timeout: 10000 });

    // 6. 重置密码并断言数据库保存的是新密码的 bcrypt 哈希
    await managedRow.getByTestId('admin-reset-password').click();
    const resetDialog = page.getByRole('dialog').filter({
        has: page.getByRole('heading', { name: /^(重置密码|Reset password)$/ }),
    });
    await expect(resetDialog).toBeVisible({ timeout: 5000 });
    await resetDialog.getByLabel(/^新密码$|^New password$/).fill('new-pass-146');
    await resetDialog.getByLabel(/^确认新密码$|^Confirm password$/).fill('new-pass-146');
    const resetResponse = page.waitForResponse((response) =>
        response.url().includes(`/api/admin/users/${scenario.user.id}`) && response.request().method() === 'PATCH');
    await resetDialog.getByRole('button', { name: /^(重置密码|Reset password)$/ }).click();
    expect((await resetResponse).ok()).toBeTruthy();
    await expect(resetDialog).toBeHidden({ timeout: 10000 });

    const updatedUser = await scenario.db.user.findUnique({ where: { id: scenario.user.id } });
    expect(updatedUser).toBeTruthy();
    expect(updatedUser?.password).not.toBe('new-pass-146');
    expect(compareSync('new-pass-146', updatedUser!.password)).toBe(true);

    // 7. 设置 AI 每日次数为 3 并保存
    await settingsDialog.locator('#ai-daily-limit').fill('3');
    const savedResponse = page.waitForResponse((response) =>
        response.url().endsWith('/api/settings') && response.request().method() === 'POST');
    await settingsDialog.getByTestId('ai-daily-limit-save').click();
    expect((await savedResponse).ok()).toBeTruthy();
    await expect(page.getByRole('status').filter({ hasText: /每日 AI 次数已保存|Daily AI limit saved/ })).toBeVisible({ timeout: 10000 });

    // 8. 刷新后重新打开用户管理，断言 AI 每日次数仍为 3
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { name: /管理员仪表盘|Admin Dashboard/ })).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: /设置|Settings/ }).click();
    const reloadedDialog = page.getByRole('dialog');
    await expect(reloadedDialog).toBeVisible({ timeout: 5000 });
    await reloadedDialog.getByRole('tab', { name: /用户管理|User Management/ }).click();
    await expect(reloadedDialog.locator('#ai-daily-limit')).toHaveValue('3');

    // 9. 普通用户访问 /admin 会被重定向到首页
    await page.context().clearCookies();
    await scenario.login(page, true);
    await page.goto('/admin');
    await page.waitForURL((url) => url.pathname === '/', { timeout: 15000 });
    await expect(page).toHaveURL(/\/$/);
});
