import { test, expect, type Page } from './support/fixtures';
import { ADMIN_PASSWORD } from './helpers';

async function login(page: Page) {
    await page.goto('/login');
    await page.getByLabel(/邮箱|Email/).fill('admin@localhost');
    await page.getByLabel(/^密码$|^Password$/).fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: /登录|Login/ }).click();
    await page.waitForURL('**/admin', { timeout: 15000 });
}

test('做错的题按计划出现在今日复习中，首页显示待复习数量', async ({ page }) => {
    test.setTimeout(60000);
    await login(page);

    // 用化学学科：其他用例按「数学」查找错题本，名称匹配为子串匹配
    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `复习测试-${Date.now()}`, stage: 'junior_high', subjectKey: 'chemistry' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();
    const questionText = `水的化学式是什么？${Date.now() % 1000}`;
    const itemRes = await page.request.post('/api/error-items', {
        data: { subjectId: notebook.id, questionText, answerText: 'H₂O', analysis: '两个氢原子和一个氧原子。', knowledgePoints: ['化学式'],
            originalImageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' },
    });
    expect(itemRes.ok()).toBeTruthy();
    const item = await itemRes.json();

    // 三天前做错：第一轮间隔一天，前天起已到期
    const takenAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const recordRes = await page.request.post('/api/practice/record', {
        data: { errorItemId: item.id, result: 'wrong', source: 'manual', takenAt },
    });
    expect(recordRes.ok()).toBeTruthy();

    try {
        expect((await page.request.patch('/api/user', { data: { adminOwnNotebookEnabled: true } })).ok()).toBeTruthy();
        await page.goto('/');
        const dueTile = page.getByRole('link', { name: /今日待复习/ });
        await expect(dueTile).toBeVisible({ timeout: 15000 });
        await expect(dueTile).not.toContainText('–');

        await dueTile.click();
        await page.waitForURL(new RegExp(`/notebooks/${notebook.id}/study`));
        await expect(page.getByRole('button', { name: '按顺序复习', exact: true })).toBeVisible();
        const entry = page.locator('div').filter({ has: page.getByText(questionText) }).filter({ has: page.getByRole('button', { name: '举一反三' }) }).last();
        await expect(entry).toBeVisible();
        await expect(entry).toContainText(/起已到期 · 第 1 \/ 6 轮/);

        // 卡片知识点标签应跳到所属错题本并按标签筛选
        await entry.getByText('化学式', { exact: true }).first().click();
        await page.waitForURL(`**/notebooks/${notebook.id}?tag=*`);
        await page.goto(`/notebooks/${notebook.id}/study`);
        await expect(page.getByRole('button', { name: '按顺序复习', exact: true })).toBeVisible();

        // 顺序复习：先在选题窗口确认本轮题数，再进入顺序复习；有文字题干同时有拍照原图时可在按钮下方展开/收起原图，跳转原题后返回仍回到本题复习页
        await page.getByRole('button', { name: '按顺序复习', exact: true }).click();
        await expect(page.getByRole('heading', { name: '选择本轮题数', exact: true })).toBeVisible();
        await page.getByRole('button', { name: '开始复习', exact: true }).click();
        await expect(page.getByText('顺序复习', { exact: true })).toBeVisible();
        const originalLink = page.locator(`a[href^="/error-items/${item.id}"]`);
        await expect(originalLink).toBeVisible();
        await page.getByRole('button', { name: '查看原题图片', exact: true }).click();
        await expect(page.locator(`img[src*="/api/error-items/${item.id}/image"]`)).toBeVisible();
        await page.getByRole('button', { name: '隐藏原题图片', exact: true }).click();
        await expect(page.locator(`img[src*="/api/error-items/${item.id}/image"]`)).toHaveCount(0);
        await originalLink.click();
        await page.waitForURL(`**/error-items/${item.id}?returnTo=*`);
        await page.getByRole('button', { name: '返回', exact: true }).click();
        await page.waitForURL(new RegExp(`/notebooks/${notebook.id}/study\\?.*session=1`));
        await expect(page.getByText('顺序复习', { exact: true })).toBeVisible();
        await expect(page.getByText(questionText)).toBeVisible();
        await page.getByRole('button', { name: '返回复习列表', exact: true }).click();
        await expect(page.getByRole('button', { name: '按顺序复习', exact: true })).toBeVisible();
    } finally {
        await page.request.patch('/api/user', { data: { adminOwnNotebookEnabled: false } });
        expect((await page.request.delete(`/api/error-items/${item.id}/delete`)).ok()).toBeTruthy();
        expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
    }
});
