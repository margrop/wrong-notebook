import { test, expect } from './support/fixtures';
import { createExam } from './support/exam-flows';

/** 试卷打印预览：屏幕态跟随主题，打印态保持白底试卷 */
test('[E2E-P06] 深色模式下打印预览外层跟随主题且打印时恢复白底', async ({ page, scenario }) => {
    test.setTimeout(120000);
    await scenario.item('A');
    await scenario.item('B');
    const id = await createExam(page, scenario);
    await expect.poll(async () => (await scenario.db.examPaper.findUniqueOrThrow({ where: { id } })).status).toBe('ready');

    // 同步设置账号与本地主题偏好为深色，避免 ThemeProvider 拉取 /api/user 时用默认 system 覆盖本地缓存
    await scenario.db.user.update({ where: { id: scenario.user.id }, data: { themePreference: 'dark' } });
    await page.addInitScript(() => localStorage.setItem('app-theme', 'dark'));
    await page.goto(`/exams/${id}/print`);
    await expect(page.locator('html')).toHaveClass(/dark/);

    const main = page.locator('main').first();
    const sheet = page.locator('.exam-sheet');
    await expect(sheet).toBeVisible({ timeout: 15000 });
    await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');

    // 屏幕态：外层不再是刺眼纯白，试卷纸张仍为白底
    const screenBackground = await main.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(screenBackground).not.toBe('rgb(255, 255, 255)');

    // 打印态：外层恢复纯白，与试卷纸张一致
    await page.emulateMedia({ media: 'print' });
    await expect(main).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});
