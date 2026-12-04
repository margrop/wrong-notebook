import { test, expect, type Page } from './support/fixtures';
import { ADMIN_PASSWORD } from './helpers';

async function login(page: Page) {
    const hydrated = page.waitForResponse((response) => response.url().endsWith('/api/register/status'));
    await page.goto('/login');
    await hydrated;
    await page.getByLabel(/邮箱|Email/).fill('admin@localhost');
    await page.getByLabel(/^密码$|^Password$/).fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: /登录|Login/ }).click();
    await page.waitForURL('**/admin', { timeout: 15000 });
}

/** 详情页中标题为 title 的卡片 */
function card(page: Page, title: string) {
    return page.locator('[data-slot="card"]').filter({ has: page.locator('[data-slot="card-title"]', { hasText: title }) });
}

test('错题详情编辑占位文案随界面语言切换，不再固定英文', async ({ page }) => {
    test.setTimeout(60000);
    await login(page);
    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `语言文案测试-${Date.now()}`, stage: 'junior_high', subjectKey: 'physics' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();
    const itemRes = await page.request.post('/api/error-items', {
        data: {
            subjectId: notebook.id,
            questionText: `语言文案题目 ${Date.now() % 1000}`,
            answerText: 's = vt',
            analysis: '路程等于速度乘以时间。',
            knowledgePoints: ['匀速直线运动'],
        },
    });
    expect(itemRes.ok()).toBeTruthy();
    const item = await itemRes.json();

    await page.goto(`/error-items/${item.id}`);
    await expect(page.getByRole('heading', { name: '错题详情' })).toBeVisible({ timeout: 15000 });

    await page.getByTitle('编辑 题目').click();
    expect(await card(page, '题目').locator('textarea').getAttribute('placeholder')).toBe('输入题目内容...');
    await card(page, '题目').getByRole('button', { name: '取消' }).click();

    await page.getByTitle('编辑 参考答案').click();
    expect(await card(page, '参考答案').locator('textarea').getAttribute('placeholder')).toBe('输入答案...');
    await card(page, '参考答案').getByRole('button', { name: '取消' }).click();

    await page.getByTitle('编辑 解析').click();
    expect(await card(page, '解析').locator('textarea').getAttribute('placeholder')).toBe('输入解析...');
    await card(page, '解析').getByRole('button', { name: '取消' }).click();

    await page.evaluate(() => localStorage.setItem('app-language', 'en'));
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Wrong Answer Detail' })).toBeVisible({ timeout: 15000 });

    await page.getByTitle('Edit Question', { exact: true }).click();
    expect(await card(page, 'Question').locator('textarea').getAttribute('placeholder')).toBe('Enter question text...');
    await card(page, 'Question').getByRole('button', { name: 'Cancel' }).click();

    await page.getByTitle('Edit Correct Answer', { exact: true }).click();
    expect(await card(page, 'Correct Answer').locator('textarea').getAttribute('placeholder')).toBe('Enter answer...');
    await card(page, 'Correct Answer').getByRole('button', { name: 'Cancel' }).click();

    await page.getByTitle('Edit Analysis', { exact: true }).click();
    expect(await card(page, 'Analysis').locator('textarea').getAttribute('placeholder')).toBe('Enter analysis...');
    await card(page, 'Analysis').getByRole('button', { name: 'Cancel' }).click();

    await page.evaluate(() => localStorage.setItem('app-language', 'zh'));
    expect((await page.request.delete(`/api/error-items/${item.id}/delete`)).ok()).toBeTruthy();
    expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
});
