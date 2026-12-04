import { test, expect } from './support/fixtures';
import { ADMIN_PASSWORD, acceptConfirmDialog } from './helpers';

/**
 * 真题库（/banks）端到端测试：
 * 管理员导入本地 JSON 题库包、重命名题库 → 普通账号搜索并「加入错题」到自己的错题本 → 管理员删除题库。
 */
test('[E2E-BK01] 管理员导入与重命名真题库，普通用户搜索并加入错题本，最后清理题库', async ({ browser, page, scenario }) => {
    const bankTitle = `E2E 测试真题库 ${scenario.id}`;
    const renamedTitle = `E2E 重命名题库 ${scenario.id}`;
    const q1Text = `已知方程 2x + 3 = 7，求解未知数。${scenario.marker}`;
    const q2Text = `下列哪个数是质数？${scenario.marker}`;

    const bankPackage = {
        format: 'wrong-notebook-question-bank',
        version: 1,
        meta: {
            id: `e2e-bank-${scenario.id}`,
            title: bankTitle,
            stage: 'junior_high',
            subject: 'math',
            grades: [7],
            source: 'E2E 模拟真题',
            license: 'MIT',
        },
        questions: [
            {
                grade: 7,
                semester: '上',
                questionType: 'calculation',
                difficultyStars: 2,
                text: q1Text,
                answer: '$x = 2$',
                analysis: '移项得 $2x = 4$，解得 $x = 2$。',
                knowledgePoints: ['一元一次方程'],
                source: '模拟卷第 1 题',
            },
            {
                grade: 7,
                semester: '上',
                questionType: 'single_choice',
                difficultyStars: 1,
                text: q2Text,
                options: { A: '4', B: '7', C: '9', D: '12' },
                answer: 'B',
                analysis: '7 只有 1 和 7 两个正因数。',
                knowledgePoints: ['质数'],
                source: '模拟卷第 2 题',
            },
        ],
    };

    // 拦截共享题库远端索引，避免触发未声明外部网络访问
    await page.route('https://cdn.jsdelivr.net/**', (route) =>
        route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
                format: 'wrong-notebook-question-bank-index',
                version: 1,
                packages: [],
            }),
        }),
    );

    let createdBankId: string | null = null;
    try {
        // 1. 管理员登录并打开 /banks
        await page.goto('/login');
        await page.locator('input[name="email"]').fill('admin@localhost');
        await page.locator('input[name="password"]').fill(ADMIN_PASSWORD);
        await page.locator('button[type="submit"]').click();
        await page.waitForURL('**/admin', { timeout: 15000 });

        await page.goto('/banks');
        await expect(page.getByRole('heading', { name: '真题库', exact: true }).first()).toBeVisible();

        // 2. 上传本地题库 JSON 包并导入
        await page.locator('input[type="file"][accept*=".json"]').setInputFiles({
            name: 'e2e-bank.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(bankPackage), 'utf8'),
        });
        await expect(page.getByText(/已选择 e2e-bank\.json.*2 题/)).toBeVisible();
        await page.getByRole('button', { name: '导入题库 · 2' }).click();

        // 题库卡片出现并点击查看详情
        const bankButton = page.getByRole('button', { name: new RegExp(bankTitle) });
        await expect(bankButton).toBeVisible({ timeout: 15000 });
        await bankButton.click();
        await expect(page.getByText(q1Text)).toBeVisible();

        const createdBank = await scenario.db.questionBank.findFirstOrThrow({ where: { name: bankTitle } });
        createdBankId = createdBank.id;

        // 3. 管理员重命名题库
        await page.getByRole('button', { name: '重命名', exact: true }).click();
        const renameInput = page.getByPlaceholder('请输入新的题库名称');
        await renameInput.fill(renamedTitle);
        await page.getByRole('button', { name: '重命名', exact: true }).last().click();
        await expect(page.getByRole('button', { name: new RegExp(renamedTitle) })).toBeVisible();

        // 4. 普通学生登录 /banks，看不到导入面板，但能搜索并把题目加入自己的错题本
        const studentContext = await browser.newContext();
        const studentPage = await studentContext.newPage();
        await scenario.guardPage(studentPage);
        try {
            await scenario.login(studentPage, false);
            await studentPage.goto('/banks');
            await expect(studentPage.getByText('题库由管理员导入和管理；其他账号可查看题目')).toBeVisible();
            await studentPage.getByRole('button', { name: new RegExp(renamedTitle) }).click();
            await expect(studentPage.getByText(q1Text)).toBeVisible();
            await expect(studentPage.getByText(q2Text)).toBeVisible();

            // 搜索过滤只剩质数题
            const searchInput = studentPage.getByPlaceholder('搜索题干、来源或题号');
            await searchInput.fill('质数');
            await searchInput.press('Enter');
            await expect(studentPage.getByText(q2Text)).toBeVisible();
            await expect(studentPage.getByText(q1Text)).toHaveCount(0);

            // 点击「加入错题」写入学生默认数学错题本
            await studentPage.getByRole('button', { name: '加入错题', exact: true }).click();
            await expect.poll(async () =>
                scenario.db.errorItem.count({ where: { userId: scenario.user.id, subjectId: scenario.book.id } }),
            ).toBe(1);
        } finally {
            await studentContext.close();
        }

        // 5. 管理员删除该题库
        await page.getByRole('button', { name: '删除题库', exact: true }).click();
        await acceptConfirmDialog(page);
        await expect(page.getByRole('button', { name: new RegExp(renamedTitle) })).toHaveCount(0);
        createdBankId = null;
    } finally {
        if (createdBankId) {
            await scenario.db.questionBank.deleteMany({ where: { id: createdBankId } });
        }
    }
});
