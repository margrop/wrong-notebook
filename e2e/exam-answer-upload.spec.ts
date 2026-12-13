import { test, expect } from './support/fixtures';
import type { Page, Scenario } from './support/fixtures';
import { acceptConfirmDialog } from './helpers';
import { openExamCreateDrawer } from './support/flows';
import { TINY_PNG_DATA_URL } from './support/e6-helpers';

/** 生成一张可供上传的纯色 PNG Buffer（无二维码） */
function plainPngBuffer(): Buffer {
    const base64 = TINY_PNG_DATA_URL.replace(/^data:image\/png;base64,/, '');
    return Buffer.from(base64, 'base64');
}

/** 创建 2 道原题试卷，打开打印页等待题目与定位二维码区域落库，返回试卷 ID */
async function createPrintedExam(page: Page, scenario: Scenario): Promise<string> {
    await scenario.item('A', { questionText: `计算 $3 + 4$。${scenario.marker}` });
    await scenario.item('B', { questionText: `计算 $5 + 6$。${scenario.marker}` });
    await scenario.login(page);

    await openExamCreateDrawer(page, scenario.book.id);
    await page.getByRole('button', { name: '原题', exact: true }).click();
    await page.locator('#exam-count').fill('2');
    await page.getByRole('button', { name: '创建原题试卷', exact: true }).click();
    await page.waitForURL(/\/exams\/[^/]+$/);
    const id = new URL(page.url()).pathname.split('/').pop()!;

    // 访问打印页，等待每题 printRegions 与 qrMarkers 测量并保存
    await page.goto(`/exams/${id}/print`);
    await expect(page.locator('.exam-qr-marker')).toHaveCount(2);
    await expect.poll(async () => {
        const questions = await scenario.db.examQuestion.findMany({ where: { paperId: id } });
        return questions.filter((q) => q.printRegions && q.qrMarkers).length;
    }, { timeout: 15000 }).toBe(2);

    return id;
}

/**
 * 试卷作答照片上传与定位二维码配准 E2E：
 * - 无二维码照片：保存整页、提示未识别到定位二维码、支持手动框选切图与删除照片
 * - 带真实定位二维码的合成照片：jsQR 自动识别配准、按打印区域自动切出全部题目并落库
 */
test.describe('试卷作答照片上传与配准', () => {
    test('[E2E-A01] 无二维码照片上传、手动框选作答区域并删除作答照片', async ({ page, scenario }) => {
        const paperId = await createPrintedExam(page, scenario);

        await page.goto(`/exams/${paperId}`);
        await page.getByRole('button', { name: '上传作答照片' }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();

        // 上传不含二维码的图片
        const fileInput = dialog.locator('input[type="file"]:not([capture])');
        await fileInput.setInputFiles({
            name: 'plain-sheet.png',
            mimeType: 'image/png',
            buffer: plainPngBuffer(),
        });

        await expect(dialog.getByText(/第 1 页已保存，切出 0 题作答区域/)).toBeVisible({ timeout: 20000 });
        await expect(dialog.getByText(/未识别到定位二维码/)).toBeVisible();

        // 校验数据库已保存 1 张作答照片页，尚无切图
        const sheets = await scenario.db.examAnswerSheet.findMany({ where: { paperId } });
        expect(sheets).toHaveLength(1);
        expect(sheets[0].page).toBe(1);

        // 第 1 题的题号按卷内 1-based 显示
        await expect(dialog.getByRole('button', { name: '1. 手动框选', exact: true })).toBeVisible();
        // 对第 1 题执行手动框选
        await dialog.getByRole('button', { name: '1. 手动框选', exact: true }).click();
        const cropImage = dialog.locator('img').last();
        await expect(cropImage).toBeVisible();
        const box = await cropImage.boundingBox();
        expect(box).not.toBeNull();
        if (box) {
            await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.15);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.85, { steps: 5 });
            await page.mouse.up();
        }
        await dialog.getByRole('button', { name: '保存作答区域' }).click();
        await expect(dialog.getByText('作答区域已保存。')).toBeVisible({ timeout: 15000 });

        const crops = await scenario.db.examAnswerCrop.findMany({ where: { sheetId: sheets[0].id } });
        expect(crops).toHaveLength(1);
        expect(crops[0].source).toBe('manual');

        // 删除本页照片，同时清理切图
        await dialog.getByRole('button', { name: '删除本页照片' }).click();
        await acceptConfirmDialog(page);
        await expect(dialog.getByText('照片已删除。')).toBeVisible();

        expect(await scenario.db.examAnswerSheet.count({ where: { paperId } })).toBe(0);
    });

    test('[E2E-A02] 带打印定位二维码的作答照片自动识别配准并切出全部题目', async ({ page, scenario }) => {
        const paperId = await createPrintedExam(page, scenario);

        // 从数据库读取打印页保存的 qrMarkers，并在浏览器中用页面已生成的真实二维码图像合成一张 1000x1414 作答页照片
        const questions = await scenario.db.examQuestion.findMany({
            where: { paperId },
            orderBy: { order: 'asc' },
        });
        const qrGeometries = await page.locator('svg.exam-qr-marker').evaluateAll((svgs) =>
            svgs.map((svg) => {
                const viewBox = svg.getAttribute('viewBox') ?? '0 0 37 37';
                const total = Number(viewBox.split(/\s+/)[2]) || 37;
                const pathD = svg.querySelector('path')?.getAttribute('d') ?? '';
                return { total, pathD };
            }),
        );
        expect(qrGeometries).toHaveLength(2);

        const markerBoxes = questions.map((q, idx) => {
            const parsed = JSON.parse(q.qrMarkers!) as Array<{ x: number; y: number; width: number; height: number }>;
            return { ...qrGeometries[idx], rect: parsed[0] };
        });

        // 使用 <= 2400 的整页尺寸（preparePhoto 不再二次缩放），用 Path2D 以整数像素/模块绘制二维码确保 jsQR 稳定解码
        const photoBase64 = await page.evaluate((items) => {
            const width = 1600;
            const height = 2260;
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);

            for (const item of items) {
                const pxPerModule = 5;
                const size = item.total * pxPerModule;
                const cx = (item.rect.x + item.rect.width / 2) * width;
                const cy = (item.rect.y + item.rect.height / 2) * height;
                const x = Math.min(width - size - 16, Math.max(16, Math.round(cx - size / 2)));
                const y = Math.min(height - size - 16, Math.max(16, Math.round(cy - size / 2)));

                ctx.save();
                ctx.translate(x, y);
                ctx.scale(pxPerModule, pxPerModule);
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, item.total, item.total);
                ctx.fillStyle = '#000000';
                ctx.fill(new Path2D(item.pathD));
                ctx.restore();
            }
            return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
        }, markerBoxes);

        // 回到试卷详情页上传合成的带二维码作答照片
        await page.goto(`/exams/${paperId}`);
        await page.getByRole('button', { name: '上传作答照片' }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();

        await dialog.locator('input[type="file"]:not([capture])').setInputFiles({
            name: 'qr-answer-page-1.png',
            mimeType: 'image/png',
            buffer: Buffer.from(photoBase64, 'base64'),
        });

        await expect(dialog.getByText('第 1 页已保存，切出 2 题作答区域。')).toBeVisible({ timeout: 25000 });
        await expect(dialog.getByText('已切出 2/2 题').first()).toBeVisible();

        // 数据库校验：2 道题均生成 source='qr' 的作答切图
        const sheet = await scenario.db.examAnswerSheet.findFirstOrThrow({ where: { paperId } });
        const crops = await scenario.db.examAnswerCrop.findMany({ where: { sheetId: sheet.id } });
        expect(crops).toHaveLength(2);
        expect(crops.every((c) => c.source === 'qr' && c.image.startsWith('data:image/'))).toBe(true);

        // 试卷详情页：切图可点击放大，查看器可关闭
        await page.reload();
        const cropButtons = page.getByRole('button', { name: '点击放大查看作答切图', exact: true });
        await expect(cropButtons).toHaveCount(2);
        await cropButtons.first().click();
        await expect(page.locator('img[alt="Full size"]')).toBeVisible();
        await page.getByRole('button', { name: /关闭/, exact: false }).click();
        await expect(page.locator('img[alt="Full size"]')).toHaveCount(0);
    });

    test('[E2E-A03] 连续上传两张无二维码照片分配递增页号，切换题目重置框选', async ({ page, scenario }) => {
        const paperId = await createPrintedExam(page, scenario);

        await page.goto(`/exams/${paperId}`);
        await page.getByRole('button', { name: '上传作答照片' }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();

        // 拍照与相册/PDF 是两个独立入口：相机入口带 capture，相册入口可多选
        await expect(dialog.getByRole('button', { name: '拍照', exact: true })).toBeVisible();
        const cameraInput = dialog.locator('input[type="file"][capture="environment"]');
        await expect(cameraInput).toHaveCount(1);
        expect(await cameraInput.getAttribute('accept')).toBe('image/*');
        const albumInput = dialog.locator('input[type="file"]:not([capture])');
        await expect(albumInput).toHaveCount(1);
        expect(await albumInput.getAttribute('multiple')).not.toBeNull();

        // 一次选择两张无二维码照片：页号应为 1、2，后页不覆盖前页
        await albumInput.setInputFiles([
            { name: 'plain-a.png', mimeType: 'image/png', buffer: plainPngBuffer() },
            { name: 'plain-b.png', mimeType: 'image/png', buffer: plainPngBuffer() },
        ]);
        await expect(dialog.getByText(/第 2 页已保存/)).toBeVisible({ timeout: 25000 });

        const sheets = await scenario.db.examAnswerSheet.findMany({ where: { paperId }, orderBy: { page: 'asc' } });
        expect(sheets.map((sheet) => sheet.page)).toEqual([1, 2]);
        await expect(dialog.getByText('第 1 页', { exact: true })).toBeVisible();
        await expect(dialog.getByText('第 2 页', { exact: true })).toBeVisible();

        // 在第 1 题画框后切到第 2 题，旧选区应清空，保存按钮回到禁用
        await dialog.getByRole('button', { name: '1. 手动框选', exact: true }).click();
        const cropImage = dialog.locator('img').last();
        await expect(cropImage).toBeVisible();
        const box = await cropImage.boundingBox();
        expect(box).not.toBeNull();
        if (box) {
            await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.15);
            await page.mouse.down();
            await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.85, { steps: 5 });
            await page.mouse.up();
        }
        await expect(dialog.getByRole('button', { name: '保存作答区域' })).toBeEnabled();

        // 框选删除按钮触控热区不小于 36×36px
        const removeBox = dialog.getByRole('button', { name: '删除第 1 个框', exact: true });
        const removeBoxSize = await removeBox.boundingBox();
        expect(removeBoxSize).not.toBeNull();
        expect(removeBoxSize!.width).toBeGreaterThanOrEqual(36);
        expect(removeBoxSize!.height).toBeGreaterThanOrEqual(36);

        await dialog.getByRole('button', { name: '2. 手动框选', exact: true }).click();
        await expect(dialog.getByRole('button', { name: '保存作答区域' })).toBeDisabled();
    });
});
