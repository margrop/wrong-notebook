import { test, expect } from './support/fixtures';

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ITEM_COUNT = 91;
const PAGE_SIZE = 18;

/** 千级列表交互：跳页、返回位置恢复、常用筛选视图与移动端筛选抽屉 */
test('错题列表跳页、位置恢复与常用筛选视图', async ({ page, scenario }) => {
    test.setTimeout(90000);
    const marker = `UX_${scenario.id}`;

    // 直接写库生成 91 道题，按创建时间倒序分页；题号文案稳定便于定位
    await scenario.db.errorItem.createMany({
        data: Array.from({ length: ITEM_COUNT }, (_, index) => ({
            id: `item-${scenario.id}-ux-${index}`,
            shortId: scenario.id.slice(0, 4) + BASE58[Math.floor(index / BASE58.length)] + BASE58[index % BASE58.length],
            userId: scenario.user.id,
            subjectId: scenario.book.id,
            originalImageUrl: '',
            questionText: `${marker} 题目 ${index}`,
            answerText: '35',
            analysis: '面积等于长乘宽。',
            createdAt: new Date(Date.now() - index * 1000),
        })),
    });

    await scenario.login(page);
    await page.goto(`/notebooks/${scenario.book.id}`);
    await expect(page.getByText(`共 ${ITEM_COUNT} 道错题`).last()).toBeVisible({ timeout: 15000 });

    // 91 题按每页 18 条共 6 页，分页器出现跳页输入
    const jumpInput = page.locator('input[type="number"]').first();
    await expect(jumpInput).toBeVisible();
    await jumpInput.fill('5');
    await page.getByRole('button', { name: '跳转' }).click();
    await expect(page.getByText(`显示第 73-90 条，共 ${ITEM_COUNT} 条`)).toBeVisible();
    await expect(page.getByText(`${marker} 题目 72`)).toBeVisible();

    // 进入详情后返回，页码与列表位置恢复
    await page.getByText(`${marker} 题目 72`).click();
    await page.waitForURL(/\/error-items\/[^/]+$/);
    await page.goBack();
    await page.waitForURL(`**/notebooks/${scenario.book.id}`);
    await expect(page.locator('input[type="number"]').first()).toHaveValue('5');
    await expect(page.getByText(`显示第 73-90 条，共 ${ITEM_COUNT} 条`)).toBeVisible();

    // 保存当前筛选为常用视图，清空后一键恢复
    const search = page.getByPlaceholder(/搜索题目或知识点/);
    await search.fill(`${marker} 题目 1`);
    await page.getByRole('button', { name: '常用筛选' }).click();
    await page.getByRole('menuitem', { name: '保存当前筛选' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: '保存筛选视图' })).toBeVisible();
    await dialog.getByLabel('视图名称').fill(`${marker} 视图`);
    await dialog.getByRole('button', { name: '保存' }).click();
    await expect(dialog).not.toBeVisible();

    await search.fill('');
    await page.getByRole('button', { name: '常用筛选' }).click();
    await page.getByRole('menuitem').filter({ hasText: `${marker} 视图` }).click();
    await expect(search).toHaveValue(`${marker} 题目 1`);
    await expect(page.getByText(`筛选结果共 11 道`)).toBeVisible();

    // 删除视图后菜单回到空状态
    await page.getByRole('button', { name: '常用筛选' }).click();
    const viewItem = page.getByRole('menuitem').filter({ hasText: `${marker} 视图` });
    await viewItem.getByRole('button', { name: '删除视图' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '常用筛选' }).click();
    await expect(page.getByRole('menuitem', { name: '还没有保存的筛选视图' })).toBeVisible();
    await page.keyboard.press('Escape');

    // 移动端高级筛选收进抽屉
    await page.setViewportSize({ width: 390, height: 844 });
    // 手机端分页器仍可跳页，翻页按钮放大后保持可点；先清除上一步留下的筛选
    await page.getByRole('button', { name: '清除筛选' }).click();
    await expect(page.getByText(`显示第 1-${PAGE_SIZE} 条，共 ${ITEM_COUNT} 条`)).toBeVisible({ timeout: 15000 });
    const mobileJump = page.locator('input[type="number"]').first();
    await expect(mobileJump).toBeVisible();
    expect(await mobileJump.getAttribute('inputMode')).toBe('numeric');
    await mobileJump.fill('2');
    await page.getByRole('button', { name: '跳转' }).click();
    await expect(page.getByText(`显示第 19-36 条，共 ${ITEM_COUNT} 条`)).toBeVisible();
    await expect(page.getByText(`${marker} 题目 18`)).toBeVisible();
    await expect(page.getByText('2 / 6')).toBeVisible();

    // 手机端工具栏只保留搜索、筛选与更多；桌面次要操作隐藏
    await expect(page.getByRole('button', { name: '常用筛选' })).toBeHidden();
    await expect(page.getByRole('button', { name: /打印/ })).toBeHidden();

    // 搜索框提供一键清空，清空后提交并恢复全量
    await search.fill(`${marker} 题目 1`);
    await page.getByRole('button', { name: '清空搜索' }).click();
    await expect(search).toHaveValue('');
    await expect(page.getByText(`显示第 1-${PAGE_SIZE} 条，共 ${ITEM_COUNT} 条`)).toBeVisible({ timeout: 15000 });

    await page.locator('button[aria-label="更多"]:not([data-testid="notebook-header-more"])').click();
    await expect(page.getByRole('menuitem', { name: /打印/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: '多选' })).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: '筛选条件' }).click();
    const mobileSheet = page.getByRole('dialog');
    await expect(mobileSheet.getByRole('heading', { name: '筛选条件' })).toBeVisible();
    await mobileSheet.getByRole('button', { name: '清除筛选' }).click();
    await expect(mobileSheet).not.toBeVisible();
    await expect(page.getByText(`显示第 1-${PAGE_SIZE} 条，共 ${ITEM_COUNT} 条`)).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: '筛选条件' }).click();
    await expect(mobileSheet).toBeVisible();
    await mobileSheet.getByRole('button', { name: '查看结果' }).click();
    await expect(mobileSheet).not.toBeVisible();
});
