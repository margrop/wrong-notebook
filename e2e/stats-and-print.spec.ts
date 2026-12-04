import { test, expect, type Page } from './support/fixtures';
import { ADMIN_PASSWORD } from './helpers';

async function login(page: Page) {
    await page.goto('/login');
    await page.getByLabel(/邮箱|Email/).fill('admin@localhost');
    await page.getByLabel(/^密码$|^Password$/).fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: /登录|Login/ }).click();
    await page.waitForURL('**/admin', { timeout: 15000 });
}

test('知识点页签按标签计数，打印预览显示所选错题本的题目和答案', async ({ page }) => {
    test.setTimeout(90000);
    await login(page);

    // 用生物学科：其他用例按「数学」查找错题本，名称匹配为子串匹配
    const suffix = Date.now() % 100000;
    const tag = `E2E 知识点 ${suffix}`;
    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `统计打印测试-${suffix}`, stage: 'junior_high', subjectKey: 'biology' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();

    const ids: string[] = [];
    try {
        // 题目文字差异要足够大，否则会被识别为重复录入而返回同一道题
        const questions = ['植物细胞特有的结构是什么', '光合作用发生在哪种细胞器', '人体血液中运输氧气的是哪种细胞'];
        for (let i = 1; i <= 3; i++) {
            const res = await page.request.post('/api/error-items', {
                data: {
                    subjectId: notebook.id,
                    questionText: `${questions[i - 1]}？细胞题 ${i}-${suffix}`,
                    answerText: `答案 ${i}-${suffix}`,
                    analysis: '解析',
                    knowledgePoints: [tag],
                },
            });
            expect(res.ok()).toBeTruthy();
            const created = await res.json();
            expect(created.duplicate).toBeFalsy();
            ids.push(created.id);
        }

        // 知识点页签：同一标签的 3 道题合计为 3 次
        await page.goto('/stats?tab=tags');
        await expect(page.getByRole('tab', { name: '知识点' })).toHaveAttribute('aria-selected', 'true');
        const row = page.locator('div.space-y-1').filter({ hasText: tag });
        await expect(row.getByText('3 次', { exact: true })).toBeVisible({ timeout: 15000 });

        // 旧链接 ?tab=tag-stats 自动映射到知识点页签
        await page.goto('/stats?tab=tag-stats');
        await expect(page.getByRole('tab', { name: '知识点' })).toHaveAttribute('aria-selected', 'true');

        // 切换标签页会记录在地址中，刷新后保持
        await page.getByRole('tab', { name: '练习统计' }).click();
        await expect(page).toHaveURL(/tab=practice/);

        // 统计中心选择学科后，点击「待复习」卡片跳转到该错题本筛选后的列表
        await page.goto(`/stats?subject=${notebook.id}`);
        await expect(page.getByRole('link', { name: '查看待复习错题' })).toBeVisible({ timeout: 15000 });
        await page.getByRole('link', { name: '查看待复习错题' }).click();
        await expect(page).toHaveURL(new RegExp(`/notebooks/${notebook.id}\\?mastery=new`));
        // 列表显示全部 3 道待复习题目
        for (let i = 1; i <= 3; i++) {
            await expect(page.getByText(`细胞题 ${i}-${suffix}`)).toBeVisible({ timeout: 15000 });
        }

        // 打印预览只显示该错题本的题目，并显示答案
        await page.goto(`/print-preview?subjectId=${notebook.id}`);
        await expect(page.getByRole('heading', { name: '打印预览' }).or(page.getByText('打印预览').first())).toBeVisible({ timeout: 15000 });
        for (let i = 1; i <= 3; i++) {
            // 文字模式默认开启，预览区与选题列表都会出现题干，取首个匹配即可
            await expect(page.getByText(`细胞题 ${i}-${suffix}`).first()).toBeVisible();
        }
        // 默认只打印题目，勾选后才显示答案；取消勾选题目后不打印该题
        await expect(page.getByText(`答案 1-${suffix}`)).not.toBeVisible();
        await page.getByRole('checkbox', { name: '显示答案' }).check();
        await expect(page.getByText(`答案 1-${suffix}`)).toBeVisible();
        const firstQuestion = page.getByRole('checkbox', { name: new RegExp(`细胞题 1-${suffix}`) });
        await expect(firstQuestion).toBeChecked();
        await firstQuestion.uncheck();
        await expect(firstQuestion).not.toBeChecked();
        await expect(page.getByRole('button', { name: '打印 / 保存 PDF' })).toBeEnabled();

        // 搜索只列出匹配的题目，清空搜索后恢复全部
        const search = page.getByRole('searchbox', { name: '搜索题目文字、编号或知识点' });
        await search.fill(`细胞题 2-${suffix}`);
        await expect(page.getByRole('checkbox', { name: new RegExp(`细胞题 2-${suffix}`) })).toBeVisible();
        await expect(page.getByRole('checkbox', { name: new RegExp(`细胞题 3-${suffix}`) })).toHaveCount(0);
        await search.fill('');
        // 预览中点「不打印此题」即取消勾选
        const thirdQuestion = page.getByRole('checkbox', { name: new RegExp(`细胞题 3-${suffix}`) });
        await expect(thirdQuestion).toBeChecked();
        const removeButtons = page.getByRole('button', { name: '不打印此题' });
        await expect(removeButtons).toHaveCount(2);
        await removeButtons.first().click();
        await expect(removeButtons).toHaveCount(1);
        // 列表按创建时间倒序，第一题为第 3 题
        await expect(thirdQuestion).not.toBeChecked();

        // 深色系统下打印时仍保持白底深色文字，不出现浅白近透明字迹
        await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
        await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
        const answerColor = await page.getByText(`答案 2-${suffix}`).evaluate((el) => getComputedStyle(el).color);
        expect(answerColor).not.toBe('rgb(255, 255, 255)');
        const channels = answerColor.match(/\d+(\.\d+)?/g)?.slice(0, 3).map(Number) ?? [];
        expect(channels).toHaveLength(3);
        // 无论是 rgb(r, g, b) 还是 oklch(L C H)，亮度/RGB 值都远低于深色前景（0.97 / 245）
        expect(channels[0]).toBeLessThan(80);
        await page.emulateMedia({ colorScheme: 'light', media: 'screen' });
    } finally {
        for (const id of ids) {
            expect((await page.request.delete(`/api/error-items/${id}/delete`)).ok()).toBeTruthy();
        }
        expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
    }
});

test('薄弱知识点可切换按小问口径，只统计该问作答证据', async ({ page }) => {
    test.setTimeout(90000);
    await login(page);

    const suffix = Date.now() % 100000;
    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `小问统计测试-${suffix}`, stage: 'junior_high', subjectKey: 'math' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();

    let itemId: string | null = null;
    try {
        const itemRes = await page.request.post('/api/error-items', {
            data: {
                subjectId: notebook.id,
                questionText: `（1）作轴对称图形；（2）求 PA+PB 最小 ${suffix}`,
                answerText: '图略；P 点',
                analysis: '解析',
                knowledgePoints: [],
                subQuestions: [
                    { index: 1, stem: '作轴对称图形', answer: '图略', tags: ['轴对称'] },
                    { index: 2, stem: '求 PA+PB 最小', answer: 'P 点', tags: ['将军饮马'] },
                ],
            },
        });
        expect(itemRes.ok()).toBeTruthy();
        const item = await itemRes.json();
        itemId = item.id;

        const recordRes = await page.request.post('/api/practice/record', {
            data: {
                errorItemId: item.id,
                difficulty: 'medium',
                source: 'manual',
                subResults: [
                    { index: 1, result: 'correct' },
                    { index: 2, result: 'wrong' },
                ],
            },
        });
        expect(recordRes.ok()).toBeTruthy();

        await page.goto('/stats?tab=wrong');
        await expect(page.getByText('薄弱知识点')).toBeVisible({ timeout: 15000 });
        await page.getByRole('button', { name: '按小问', exact: true }).click();

        // 第 1 问做对：轴对称不应算薄弱；第 2 问做错：将军饮马计入
        await expect(page.getByText('将军饮马', { exact: true })).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('轴对称', { exact: true })).toHaveCount(0);
    } finally {
        if (itemId) expect((await page.request.delete(`/api/error-items/${itemId}/delete`)).ok()).toBeTruthy();
        expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
    }
});

test.describe('手机学习日历', () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test('点击热力图方格显示当天录题与练习数', async ({ page, scenario }) => {
        await scenario.login(page);
        const item = await scenario.item('A');
        const recordRes = await page.request.post('/api/practice/record', {
            data: { errorItemId: item.id, difficulty: 'medium', source: 'manual', result: 'wrong' },
        });
        expect(recordRes.ok()).toBeTruthy();

        await page.goto('/stats?tab=practice');
        await expect(page.getByText('学习日历', { exact: true })).toBeVisible({ timeout: 15000 });
        // 今天至少录入 1 题、练习 1 次；选最近一个匹配的方格（最新一周在右侧）
        const cell = page.getByRole('button', { name: /录入 1 题，练习 1 次/ }).last();
        await expect(cell).toBeVisible();
        await cell.click();
        await expect(cell).toHaveAttribute('aria-pressed', 'true');
        const detail = page.getByTestId('heatmap-day-detail');
        await expect(detail).toHaveText(/录入 1 题，练习 1 次/);
        await cell.click();
        await expect(detail).toHaveCount(0);
    });
});
