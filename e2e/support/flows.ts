import { resolve } from 'node:path';
import { expect } from './fixtures';
import type { Page, Scenario } from './fixtures';

export const viewports = [
    { name: '桌面', viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false },
    { name: '手机', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
];

/** 点击校对页「保存到错题本」按钮：窄屏（<1024px）优先点底部固定栏，避免与顶部栏或「保存并下一题」冲突 */
export async function saveCorrectionToNotebook(page: Page) {
    const mobileSaveBar = page.getByTestId('correction-mobile-save-bar');
    const saveButton = (await mobileSaveBar.isVisible())
        ? mobileSaveBar.getByRole('button', { name: /保存到错题本|Save to Notebook/ })
        : page.getByRole('button', { name: /保存到错题本|Save to Notebook/ });
    await saveButton.click();
}

/** 确保校对页题目内容处于源代码模式后再输入（默认即为源代码） */
export async function editCorrectionQuestion(page: Page) {
    const pane = page.locator('#correction-edit-pane');
    const paneToggle = page.getByRole('tablist', { name: /编辑与预览切换|Edit and preview panes/ });
    if (await paneToggle.isVisible()) {
        await paneToggle.getByRole('tab', { name: /^(编辑|Edit)$/ }).click();
    }
    await pane.getByRole('tab', { name: /源代码|Source/ }).first().click();
    return pane.locator('textarea').first();
}

export async function importImage(page: Page, scenario: Scenario, confirm: boolean, onCorrection?: (page: Page) => Promise<void>) {
    await scenario.db.user.update({ where: { id: scenario.user.id }, data: { confirmBeforeImport: confirm } });
    await scenario.control({ hold: true });
    await scenario.login(page);
    const viewport = page.viewportSize();
    const isMobileViewport = Boolean(viewport && viewport.width < 768);
    // 移动端首页强制静默自动入库，待校对流程走错题本内录题页
    const targetUrl = isMobileViewport && confirm
        ? `/notebooks/${scenario.book.id}/add`
        : confirm ? '/' : `/?notebook=${scenario.book.id}`;
    await page.goto(targetUrl);
    if (isMobileViewport && !confirm) {
        await expect(page.getByTestId('mobile-capture-zone')).toBeVisible();
    }
    await page.getByTestId('camera-input').setInputFiles(resolve('src/__tests__/fixtures/images/math_test.png'));
    await expect(page.getByRole('heading', { name: /裁剪|Crop/ })).toBeVisible();
    await page.getByRole('button', { name: /确认|Confirm/ }).click();
    await expect.poll(async () => (await scenario.model()).calls.filter((call) => call.operation === 'analysis').length).toBe(1);
    if (!(isMobileViewport && !confirm)) {
        await expect(page.getByRole('progressbar')).toBeVisible();
    }
    await scenario.control({ hold: false });
    if (confirm) {
        // 识别完成后状态卡提示待校对，由用户主动进入校对页
        await page.getByTestId('pending-import-task').getByRole('button', { name: '继续校对' }).click();
        await expect(page.getByRole('heading', { level: 2 })).toContainText(/校对|Review|Correct/);
        if (onCorrection) await onCorrection(page);
        const question = await editCorrectionQuestion(page);
        await expect(question).toHaveValue(`求解方程 x + 2 = 5。${scenario.marker}`);
        await question.fill(`校对后的方程 x + 2 = 5。${scenario.marker}`);
        await expect(page.getByText('一元一次方程', { exact: true }).first()).toBeVisible();
        await saveCorrectionToNotebook(page);
    } else await expect(page.getByRole('heading', { name: /校对|Review & Correct/ })).toHaveCount(0);
    await expect.poll(() => scenario.db.errorItem.count({ where: { userId: scenario.user.id } })).toBe(1);
    const item = await scenario.db.errorItem.findFirstOrThrow({ where: { userId: scenario.user.id }, include: { tags: true } });
    expect(item).toMatchObject({ subjectId: scenario.book.id, gradeSemester: '初二上', answerText: 'x = 3' });
    expect(item.tags.map((tag) => tag.name)).toContain('一元一次方程');
    expect((await scenario.model()).calls.find((call) => call.operation === 'analysis')?.hasImage).toBe(true);
    expect(await scenario.records()).toHaveLength(0);
    await page.goto(`/error-items/${item.id}`);
    await expect(page.getByText(item.questionText!, { exact: false }).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(item.questionText!, { exact: false }).first()).toBeVisible();
    return item;
}

export async function directEntry(page: Page, scenario: Scenario, question: string, group?: string, stay = false) {
    if (!stay) await page.goto(`/?notebook=${scenario.book.id}`);
    if (!stay) await page.getByRole('tab', { name: '手动填题（不走 AI）', exact: true }).click();
    await page.getByPlaceholder(/输入题目内容/).fill(question);
    await page.getByPlaceholder(/输入参考答案/).fill('参考答案');
    if (group) {
        await page.getByRole('combobox').filter({ hasText: /选择卷别|A卷|B卷|其他/ }).click();
        await page.getByRole('option', { name: group, exact: true }).click();
    }
    const response = page.waitForResponse((value) => value.url().endsWith('/api/error-items') && value.request().method() === 'POST');
    await page.getByRole('button', { name: '直接保存', exact: true }).click();
    const saved = await response;
    expect([200, 201]).toContain(saved.status());
    return saved.json() as Promise<{ id: string; duplicate?: boolean; paperLevel?: string | null }>;
}

export async function openSettings(page: Page, tab = '通用') {
    await page.getByRole('button', { name: '设置', exact: true }).click();
    const dialog = page.getByRole('dialog');
    if (await dialog.getByRole('tab', { name: tab, exact: true }).count()) await dialog.getByRole('tab', { name: tab, exact: true }).click();
    return dialog;
}

/** 打开错题列表工具栏「更多」菜单并进入多选模式（避开页头的 notebook-header-more 按钮） */
export async function enterSelectMode(page: Page) {
    await page.locator('button[aria-label="更多"]:not([data-testid="notebook-header-more"])').click();
    await page.getByRole('menuitem', { name: '多选', exact: true }).click();
}

/** 打开错题本页头「更多」菜单并点击指定菜单项（如共享成员、删除、重命名） */
export async function openNotebookHeaderAction(page: Page, name: string | RegExp) {
    await page.getByTestId('notebook-header-more').click();
    await page.getByRole('menuitem', { name, ...(typeof name === 'string' ? { exact: true } : {}) }).click();
}

/** 进入错题本组卷打印页并打开新建试卷抽屉 */
export async function openExamCreateDrawer(page: Page, bookId?: string) {
    await page.goto(bookId ? `/notebooks/${bookId}/exams` : '/exams');
    await page.getByRole('button', { name: '新建试卷', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15000 });
}
