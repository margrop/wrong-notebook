import { test, expect } from './support/fixtures';
import { acceptConfirmDialog, ADMIN_PASSWORD } from './helpers';

test.describe('Authentication Flow', () => {

    test('Registration and fallback Login', async ({ page, scenario }) => {
        // 增加测试超时时间
        test.setTimeout(60000);

        const user = {
            name: `jason-${scenario.id}`,
            email: `auth-${scenario.id}@example.test`,
            password: '123456',
            stage: 'junior_high',
            year: String(new Date().getFullYear() - 2) // 使用相对年份，避免长期运行后样本失效。
        };

        // --- Try Registration ---
        await page.goto('/register');

        // Wait for page to be ready (bypassing loading state)
        // "注册" or "Create an Account"
        await expect(page.locator('body')).toContainText(/注册|Register/, { timeout: 15000 });

        // Selectors by NAME (Robust now)
        await page.locator('input[name="name"]').fill(user.name);
        await page.locator('input[name="email"]').fill(user.email);
        await page.locator('input[name="password"]').fill(user.password);
        await page.locator('input[name="confirmPassword"]').fill(user.password);

        // Education Stage
        await page.locator('select[name="educationStage"]').selectOption(user.stage);

        // Enrollment Year
        await page.locator('input[name="enrollmentYear"]').fill(user.year);

        // Submit
        await page.locator('button[type="submit"]').click();

        // --- Handle Result ---
        try {
            // Error: "该邮箱已被注册"
            const errorLocator = page.locator('.text-red-500');

            // Race: Error text OR redirect to login
            await Promise.race([
                expect(errorLocator).toBeVisible({ timeout: 5000 }),
                page.waitForURL('**/login', { timeout: 5000 })
            ]);

            if (await errorLocator.isVisible()) {
                console.log('Registration error visible, going to login.');
                await page.goto('/login');
            }
        } catch {
            if (page.url().includes('/login')) {
                console.log('Redirected to login page automatically.');
            } else {
                console.log('State unclear, forcing login.');
                await page.goto('/login');
            }
        }

        // --- Login Flow ---
        // Ensure we are on login page
        await page.waitForURL('**/login');

        await page.locator('input[name="email"]').fill(user.email);
        await page.locator('input[name="password"]').fill(user.password);

        await page.locator('button[type="submit"]').click();

        // --- Verify Success ---
        // Wait for redirect to home
        await page.waitForURL('/', { timeout: 10000 });

        // 新注册用户首次进入时弹出 AI 数据授权，同意后关闭
        const consent = page.getByRole('dialog', { name: /AI 数据授权|AI data sharing/ });
        await expect(consent).toBeVisible({ timeout: 10000 });
        await expect(consent).toContainText(/题目的文字和图片|Question text and images/);
        await consent.getByRole('button', { name: /同意并继续|Agree and continue/ }).click();
        await expect(consent).toBeHidden();
        await expect.poll(async () => (await scenario.db.user.findUnique({ where: { email: user.email }, select: { aiDataConsentAt: true } }))?.aiDataConsentAt).not.toBeNull();

        // Verify Content
        await expect(page.locator('body')).toContainText(user.name);

        // --- Logout User ---
        await page.getByRole('button', { name: /^(设置|Settings)$/ }).click();
        const userSettings = page.getByRole('dialog');
        await expect(userSettings).toBeVisible({ timeout: 5000 });
        const accountTab = userSettings.getByRole('tab', { name: /^(Account|账户)$/ });
        if (await accountTab.count()) await accountTab.click();
        await userSettings.getByRole('button', { name: /^(Logout|退出登录)$/ }).click();
        await acceptConfirmDialog(page);
        await page.waitForURL('**/login');

        // --- Login as Admin ---
        await page.locator('input[name="email"]').fill('admin@localhost');
        await page.locator('input[name="password"]').fill(ADMIN_PASSWORD);
        await page.locator('button[type="submit"]').click();

        // Verify Admin Login and Home Page
        await page.waitForURL('**/admin');

        // --- Go to Settings > User Management ---
        // Open Settings (Button with gear icon, sr-only text "Settings" or "设置")
        await page.getByRole('button').filter({ has: page.locator('svg.lucide-settings') }).click();

        // Wait for Dialog
        const adminSettings = page.getByRole('dialog');
        await expect(adminSettings).toBeVisible({ timeout: 5000 });

        // Click "User Management" / "用户管理" Tab
        await adminSettings.getByRole('tab', { name: /User Management|用户管理/ }).click();

        // 等待用户列表加载

        // --- Delete User 'jason' ---
        // 管理后台首页也有用户表，只在设置对话框内定位目标行，避免读到未刷新的旧行
        const userRow = adminSettings.locator('tr').filter({ hasText: user.email });

        // 使用更长的超时时间等待用户行出现
        await expect(userRow).toBeVisible({ timeout: 10000 });

        // Click Delete button in that row (Trash icon)
        // The button has title "Delete" or "删除"
        await userRow.getByRole('button', { name: /Delete|删除/ }).click();

        // 删除确认为页面内确认框
        await acceptConfirmDialog(page);

        // Verify user is gone
        await expect(adminSettings.locator('tr').filter({ hasText: user.email })).not.toBeVisible({ timeout: 5000 });

        // --- Logout Admin ---
        await adminSettings.getByRole('tab', { name: /^(Account|账户)$/ }).click();
        await adminSettings.getByRole('button', { name: /^(Logout|退出登录)$/ }).click();
        await acceptConfirmDialog(page);
        await page.waitForURL('**/login');

    });
});
