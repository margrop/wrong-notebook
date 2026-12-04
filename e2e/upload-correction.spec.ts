import { test, expect } from './support/fixtures';
import { importImage } from './support/flows';
import { acceptConfirmDialog } from './helpers';

test('没有卷别分组时也能首次校对保存，随后刷新并删除', async ({ page, scenario }) => {
    // 只有管理员账号在错题与错题本详情页保留删除入口
    await scenario.db.user.update({ where: { id: scenario.user.id }, data: { role: 'admin' } });
    await scenario.db.paperGroup.deleteMany({ where: { userId: scenario.user.id } });
    const item = await importImage(page, scenario, true);
    const group = await scenario.db.paperGroup.findUniqueOrThrow({ where: { userId_key: { userId: scenario.user.id, key: 'a' } } });
    expect(item.paperLevel).toBe(group.id);
    await expect(page.getByText('校对后的方程', { exact: false })).toBeVisible();
    await expect(page.getByText('待复习', { exact: true }).first()).toBeVisible();
    expect(item.masteryLevel).toBe(0);
    await page.getByRole('button', { name: /^(删除|Delete)$/ }).click();
    await acceptConfirmDialog(page);
    await expect.poll(() => scenario.db.errorItem.count({ where: { id: item.id } })).toBe(0);
    await page.goto(`/notebooks/${scenario.book.id}`);
    await expect(page.getByText('共 0 道错题', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^(删除|Delete)$/ }).click();
    await acceptConfirmDialog(page);
    await page.waitForURL('**/notebooks');
    expect(await scenario.db.subject.findUnique({ where: { id: scenario.book.id } })).toBeNull();
});
