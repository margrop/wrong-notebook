import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
function card(page: Page, title: string | RegExp) {
    return page.locator('[data-slot="card"]').filter({ has: page.locator('[data-slot="card-title"]', { hasText: title }) });
}

/** 在浏览器中解码保存的 JPEG，读取指定位置的像素颜色 */
async function inspectJpeg(page: Page, dataUrl: string, points: Array<[number, number]>) {
    return page.evaluate(async ({ url, samples }) => {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob());
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        return {
            width: bitmap.width,
            height: bitmap.height,
            colors: samples.map(([x, y]) => Array.from(context.getImageData(Math.round(x * bitmap.width), Math.round(y * bitmap.height), 1, 1).data.slice(0, 3))),
        };
    }, { url: dataUrl, samples: points });
}

const isWhite = ([r, g, b]: number[]) => r > 220 && g > 220 && b > 220;

test('错题详情页显示各区块，编辑后保存并在刷新后保留', async ({ page }) => {
    test.setTimeout(60000);
    await login(page);

    // 通过接口准备错题本和错题，避免依赖 AI 识别。
    // 用物理学科：其他用例按「数学」查找错题本，名称匹配为子串匹配，不能出现「数学」字样
    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `详情页测试-${Date.now()}`, stage: 'junior_high', subjectKey: 'physics' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();
    const itemRes = await page.request.post('/api/error-items', {
        data: {
            subjectId: notebook.id,
            questionText: `匀速运动的物体 ${Date.now() % 1000} 秒内通过的路程`,
            answerText: 's = vt',
            analysis: '路程等于速度乘以时间。',
            knowledgePoints: ['匀速直线运动'],
        },
    });
    expect(itemRes.ok()).toBeTruthy();
    const item = await itemRes.json();

    await page.goto(`/error-items/${item.id}`);
    await expect(page.getByRole('heading', { name: '错题详情' })).toBeVisible({ timeout: 15000 });
    await expect(card(page, '题目')).toContainText('匀速运动的物体');
    await expect(card(page, '题目')).toContainText('匀速直线运动');
    await expect(card(page, '参考答案')).toContainText('s = vt');
    await expect(card(page, /^解析$/)).toContainText('路程等于速度乘以时间。');
    await expect(card(page, '你的笔记 / 答案')).toContainText('暂无笔记');

    // 桌面双列：题目与解析顶部对齐且同屏可见（#56）
    const questionBox = await card(page, '题目').boundingBox();
    const analysisBox = await card(page, /^解析$/).boundingBox();
    expect(questionBox).not.toBeNull();
    expect(analysisBox).not.toBeNull();
    expect(Math.abs(questionBox!.y - analysisBox!.y)).toBeLessThan(8);
    expect(Math.max(questionBox!.y, analysisBox!.y) + Math.min(questionBox!.height, analysisBox!.height)).toBeLessThan(900);

    // 移动端恢复单列堆叠，解析排在题目之后
    await page.setViewportSize({ width: 390, height: 844 });
    const stackedQuestionBox = await card(page, '题目').boundingBox();
    const stackedAnalysisBox = await card(page, /^解析$/).boundingBox();
    expect(stackedQuestionBox).not.toBeNull();
    expect(stackedAnalysisBox).not.toBeNull();
    expect(stackedAnalysisBox!.y).toBeGreaterThan(stackedQuestionBox!.y);
    await page.setViewportSize({ width: 1280, height: 900 });

    // 年级有明确编辑入口，跨学段修改后持久保存。
    await page.getByRole('heading', { name: '试题信息' }).locator('..').getByRole('button', { name: '编辑' }).click();
    await page.getByRole('combobox', { name: '年级/学期' }).selectOption('高二下');
    await card(page, '题目').getByRole('button', { name: '保存', exact: true }).click();
    await expect(card(page, '题目')).toContainText('高二下');

    // 编辑笔记并保存
    const notes = card(page, '你的笔记 / 答案');
    await notes.getByRole('button', { name: '编辑' }).click();
    await notes.locator('textarea').fill('注意单位换算');
    await notes.getByRole('button', { name: '保存' }).click();
    await expect(notes.getByRole('button', { name: '编辑', exact: true })).toBeVisible();
    await expect(notes).toContainText('注意单位换算');

    // 取消编辑不保存修改
    const analysis = card(page, /^解析$/);
    await analysis.getByRole('button', { name: '编辑' }).click();
    await analysis.locator('textarea').fill('不应保存的内容');
    await analysis.getByRole('button', { name: '取消' }).click();
    await expect(analysis).toContainText('路程等于速度乘以时间。');

    // 刷新后笔记仍在
    await page.reload();
    await expect(card(page, '你的笔记 / 答案')).toContainText('注意单位换算', { timeout: 15000 });
    await expect(card(page, /^解析$/)).toContainText('路程等于速度乘以时间。');
    await expect(card(page, '题目')).toContainText('高二下');
    expect((await (await page.request.get(`/api/error-items/${item.id}`)).json()).gradeSemester).toBe('高二下');

    // 删除本用例创建的错题和错题本（错题本须为空才能删除），不影响其他用例
    expect((await page.request.delete(`/api/error-items/${item.id}/delete`)).ok()).toBeTruthy();
    expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
});

test('从原题图片截取时可擦除做题痕迹，更新后的图片落库', async ({ page }) => {
    test.setTimeout(60000);
    await login(page);
    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `原图截取测试-${Date.now()}`, stage: 'junior_high', subjectKey: 'physics' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();
    const originalImageUrl = `data:image/jpeg;base64,${readFileSync(resolve('src/__tests__/fixtures/images/orientation-6.jpg')).toString('base64')}`;
    const itemRes = await page.request.post('/api/error-items', {
        data: {
            subjectId: notebook.id,
            questionText: `原图截取题目 ${Date.now() % 1000}`,
            answerText: 's = vt',
            analysis: '路程等于速度乘以时间。',
            knowledgePoints: ['匀速直线运动'],
            originalImageUrl,
        },
    });
    expect(itemRes.ok()).toBeTruthy();
    const item = await itemRes.json();

    await page.goto(`/error-items/${item.id}`);
    await expect(page.getByRole('heading', { name: '错题详情' })).toBeVisible({ timeout: 15000 });
    await card(page, '题目').getByRole('button', { name: '从原图截取' }).click();
    await page.getByRole('dialog').getByRole('button', { name: '确认' }).click();
    await expect(page.getByRole('heading', { name: /裁剪|Crop/ })).toBeVisible({ timeout: 15000 });
    await page.getByRole('button', { name: /擦除做题痕迹|Erase handwriting/ }).click();
    const canvas = page.getByRole('dialog').locator('canvas').first();
    const box = await canvas.boundingBox();
    if (!box) throw new Error('擦除画布没有可测量的边界');
    // 原图旋转后红块位于右上角，涂过该处应变为白色
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.05);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.05, { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: /完成擦除|Done erasing/ }).click();
    await page.getByRole('button', { name: /确认|Confirm/ }).click();

    await expect.poll(async () => (await (await page.request.get(`/api/error-items/${item.id}`)).json()).originalImageUrl !== item.originalImageUrl).toBe(true);
    const updated = await (await page.request.get(`/api/error-items/${item.id}`)).json();
    const { colors } = await inspectJpeg(page, updated.originalImageUrl, [[0.9, 0.05], [0.1, 0.05]]);
    expect(isWhite(colors[0]), `擦除处应为白色：${colors[0]}`).toBe(true);
    expect(isWhite(colors[1]), `未擦除处保持原样：${colors[1]}`).toBe(true);

    expect((await page.request.delete(`/api/error-items/${item.id}/delete`)).ok()).toBeTruthy();
    expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
});

test('详情页可上传清晰配图，并切换回 AI 重绘', async ({ page }) => {
    test.setTimeout(60000);
    await login(page);
    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `上传配图测试-${Date.now()}`, stage: 'junior_high', subjectKey: 'physics' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();
    const itemRes = await page.request.post('/api/error-items', {
        data: {
            subjectId: notebook.id,
            questionText: `上传配图题目 ${Date.now() % 1000}`,
            answerText: 's = vt',
            analysis: '路程等于速度乘以时间。',
            knowledgePoints: ['匀速直线运动'],
            figureSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><rect x="5" y="5" width="90" height="50" fill="none" stroke="black"/></svg>',
            figureSource: 'svg',
        },
    });
    expect(itemRes.ok()).toBeTruthy();
    const item = await itemRes.json();

    await page.goto(`/error-items/${item.id}`);
    await expect(page.getByRole('heading', { name: '错题详情' })).toBeVisible({ timeout: 15000 });

    const saved = page.waitForResponse((response) => response.url().includes(`/api/error-items/${item.id}/figure-image`) && response.request().method() === 'PUT');
    const chooser = page.waitForEvent('filechooser');
    await card(page, '题目').getByRole('button', { name: '上传配图', exact: true }).click();
    await (await chooser).setFiles(resolve('src/__tests__/fixtures/images/orientation-6.jpg'));
    const saveResponse = await saved;
    expect(saveResponse.ok()).toBeTruthy();

    await expect.poll(async () => (await (await page.request.get(`/api/error-items/${item.id}`)).json()).figureSource).toBe('upload');
    const updated = await (await page.request.get(`/api/error-items/${item.id}`)).json();
    expect(updated.figureUploadImage).toMatch(/^data:image\/(png|jpeg|webp);base64,/);
    const sourceGroup = card(page, '题目').getByRole('group', { name: '配图来源' });
    await expect(sourceGroup.getByRole('button', { name: 'AI 重绘', exact: true })).toBeVisible();
    await expect(sourceGroup.getByRole('button', { name: '上传配图', exact: true })).toBeVisible();
    await expect(card(page, '题目').locator(`img[src="${updated.figureUploadImage}"]`)).toBeVisible();

    await sourceGroup.getByRole('button', { name: 'AI 重绘', exact: true }).click();
    await expect.poll(async () => (await (await page.request.get(`/api/error-items/${item.id}`)).json()).figureSource).toBe('svg');

    expect((await page.request.delete(`/api/error-items/${item.id}/delete`)).ok()).toBeTruthy();
    expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
});

test('多小问题目在详情页分区展示并可人工修正边界与内容', async ({ page }) => {
    test.setTimeout(60000);
    await login(page);

    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `小问测试-${Date.now()}`, stage: 'junior_high', subjectKey: 'physics' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();
    const itemRes = await page.request.post('/api/error-items', {
        data: {
            subjectId: notebook.id,
            questionText: `实验步骤如下：\n（1）测量物体的速度；\n（2）计算通过的路程。`,
            answerText: '（1）2 m/s；\n（2）6 m',
            analysis: '先测速，再按 s = vt 计算。',
            knowledgePoints: ['匀速直线运动'],
        },
    });
    expect(itemRes.ok()).toBeTruthy();
    const item = await itemRes.json();
    expect(JSON.parse(item.subQuestions)).toEqual([
        { index: 1, stem: '测量物体的速度；', answer: '2 m/s' },
        { index: 2, stem: '计算通过的路程。', answer: '6 m' },
    ]);

    await page.goto(`/error-items/${item.id}`);
    await expect(page.getByRole('heading', { name: '错题详情' })).toBeVisible({ timeout: 15000 });
    const subCard = card(page, '小问');
    await expect(subCard).toContainText('第 1 小问');
    await expect(subCard).toContainText('测量物体的速度');
    await expect(subCard).toContainText('2 m/s');
    await expect(subCard).toContainText('第 2 小问');
    await expect(subCard).toContainText('计算通过的路程');

    await subCard.getByRole('button', { name: '编辑' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: '编辑小问边界与内容' })).toBeVisible();
    const textareas = dialog.locator('textarea');
    await expect(textareas).toHaveCount(4);
    await textareas.first().fill('测量物体的速度并记录单位');
    const saved = page.waitForResponse((response) => response.url().includes(`/api/error-items/${item.id}`) && response.request().method() === 'PUT');
    await dialog.getByRole('button', { name: '保存' }).click();
    expect((await saved).ok()).toBeTruthy();
    await expect(dialog).not.toBeVisible();
    await expect(subCard).toContainText('测量物体的速度并记录单位');

    await page.reload();
    await expect(card(page, '小问')).toContainText('测量物体的速度并记录单位', { timeout: 15000 });
    const updated = await (await page.request.get(`/api/error-items/${item.id}`)).json();
    expect(JSON.parse(updated.subQuestions)[0].stem).toBe('测量物体的速度并记录单位');

    expect((await page.request.delete(`/api/error-items/${item.id}/delete`)).ok()).toBeTruthy();
    expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
});

test('移动端大图查看器关闭按钮在安全区内、锁定滚动、Esc 与双击缩放；编辑控件字号不低于 16px', async ({ page }) => {
    test.setTimeout(60000);
    await login(page);
    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `大图查看器测试-${Date.now()}`, stage: 'junior_high', subjectKey: 'physics' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();
    const originalImageUrl = `data:image/jpeg;base64,${readFileSync(resolve('src/__tests__/fixtures/images/orientation-6.jpg')).toString('base64')}`;
    const itemRes = await page.request.post('/api/error-items', {
        data: {
            subjectId: notebook.id,
            questionText: `大图查看器题目 ${Date.now() % 1000}`,
            answerText: 's = vt',
            analysis: '路程等于速度乘以时间。',
            knowledgePoints: ['匀速直线运动'],
            originalImageUrl,
        },
    });
    expect(itemRes.ok()).toBeTruthy();
    const item = await itemRes.json();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/error-items/${item.id}`);
    await expect(page.getByRole('heading', { name: '错题详情' })).toBeVisible({ timeout: 15000 });
    await card(page, '题目').getByRole('button', { name: '查看原题图片' }).click();
    await page.getByRole('img', { name: '原始问题' }).click();

    const viewer = page.getByRole('img', { name: 'Full size' });
    await expect(viewer).toBeVisible();
    const close = page.getByRole('button', { name: /关闭|Close/ });
    const closeBox = await close.boundingBox();
    expect(closeBox).not.toBeNull();
    expect(closeBox!.x).toBeGreaterThanOrEqual(0);
    expect(closeBox!.x + closeBox!.width).toBeLessThanOrEqual(390);
    expect(closeBox!.y).toBeGreaterThanOrEqual(0);
    expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(844);
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');

    await viewer.dblclick();
    expect(await viewer.getAttribute('style')).toContain('scale(2)');
    await page.keyboard.press('Escape');
    await expect(close).not.toBeVisible();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe('');

    // iOS Safari 聚焦 <16px 的表单控件会强制放大页面：移动端 textarea 与原生 select 均为 16px
    await page.getByTitle('编辑 题目').click();
    const questionEditor = card(page, '题目').locator('textarea');
    expect(await questionEditor.evaluate((element) => getComputedStyle(element).fontSize)).toBe('16px');
    await card(page, '题目').getByRole('button', { name: '取消' }).click();
    await page.getByTitle('编辑 试题信息').click();
    const gradeSelect = page.getByRole('combobox', { name: '年级/学期' });
    expect(await gradeSelect.evaluate((element) => getComputedStyle(element).fontSize)).toBe('16px');
    await card(page, '题目').getByRole('button', { name: '取消' }).click();

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByTitle('编辑 题目').click();
    expect(await questionEditor.evaluate((element) => getComputedStyle(element).fontSize)).toBe('14px');
    await card(page, '题目').getByRole('button', { name: '取消' }).click();
    await page.getByTitle('编辑 试题信息').click();
    expect(await gradeSelect.evaluate((element) => getComputedStyle(element).fontSize)).toBe('14px');
    await card(page, '题目').getByRole('button', { name: '取消' }).click();

    expect((await page.request.delete(`/api/error-items/${item.id}/delete`)).ok()).toBeTruthy();
    expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
});

test('手机竖屏动画进度条独占一行，浮层全屏预留安全区', async ({ page, scenario }) => {
    test.setTimeout(90000);
    await scenario.db.user.update({ where: { id: scenario.user.id }, data: { enableSvgAnimation: true } });
    const item = await scenario.db.errorItem.create({
        data: {
            id: `item-${scenario.id}-svg`,
            shortId: `${scenario.id.slice(0, 4)}SVG`,
            userId: scenario.user.id,
            subjectId: scenario.book.id,
            originalImageUrl: '',
            questionText: `动画讲解进度测试 ${scenario.marker}`,
            answerText: '圆的半径随时间变化。',
            analysis: '动画展示了半径的变化过程。',
            svgAnimation: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><circle cx="400" cy="250" r="100" fill="blue"><animate attributeName="r" values="100;150;100" dur="10s" repeatCount="1"/></circle></svg>',
        },
    });
    await scenario.login(page);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(`/error-items/${item.id}`);
    await expect(page.locator('iframe[title="动画讲解"]')).toBeVisible({ timeout: 15000 });

    // 375px 竖屏下进度条独占一行，宽度不再被 7 个控件挤到几十像素
    const ranges = page.locator('input[type="range"]');
    await expect(ranges).toHaveCount(2);
    const mobileRange = ranges.first();
    await expect(mobileRange).toBeVisible();
    const rangeBox = await mobileRange.boundingBox();
    const playBox = await page.getByRole('button', { name: '播放', exact: true }).boundingBox();
    expect(rangeBox).not.toBeNull();
    expect(playBox).not.toBeNull();
    expect(rangeBox!.width).toBeGreaterThan(250);
    expect(rangeBox!.y).toBeLessThan(playBox!.y);

    // 模拟不支持原生 Fullscreen 的手机浏览器，浮层全屏需落在视口内并预留安全区
    await page.evaluate(() => {
        Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined, configurable: true });
    });
    await page.getByRole('button', { name: '全屏', exact: true }).click();
    const container = page.getByTestId('svg-animation-player');
    await expect(container).toBeVisible();
    const containerBox = await container.boundingBox();
    expect(containerBox).not.toBeNull();
    expect(containerBox!.x).toBe(0);
    expect(containerBox!.y).toBe(0);
    expect(containerBox!.width).toBe(375);
    expect(containerBox!.height).toBe(667);
    const padding = await container.evaluate((element) => {
        const style = getComputedStyle(element);
        return { top: parseFloat(style.paddingTop), bottom: parseFloat(style.paddingBottom), left: parseFloat(style.paddingLeft), right: parseFloat(style.paddingRight) };
    });
    expect(padding.top).toBeGreaterThanOrEqual(16);
    expect(padding.bottom).toBeGreaterThanOrEqual(16);
    expect(padding.left).toBeGreaterThanOrEqual(16);
    expect(padding.right).toBeGreaterThanOrEqual(16);
    await expect(page.getByRole('button', { name: '退出全屏', exact: true })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: '退出全屏', exact: true })).toHaveCount(0);
});

test('学生查看错题详情时答案与解析默认折叠，管理员视角展开', async ({ page }) => {
    test.setTimeout(60000);
    await login(page);

    const studentEmail = `collapse-${Date.now()}@example.test`;
    const created = await page.request.post('/api/register', {
        data: { name: '折叠测试学生', email: studentEmail, password: 'student-pass-123' },
    });
    expect(created.ok()).toBeTruthy();

    // 学生登录后先同意 AI 授权，避免首次进入详情页弹出授权窗口
    await page.context().clearCookies();
    const hydrated = page.waitForResponse((response) => response.url().endsWith('/api/register/status'));
    await page.goto('/login');
    await hydrated;
    await page.getByLabel(/邮箱|Email/).fill(studentEmail);
    await page.getByLabel(/^密码$|^Password$/).fill('student-pass-123');
    await page.getByRole('button', { name: /登录|Login/ }).click();
    // 学生登录后落在根路径，管理员才直达 /admin
    await page.waitForURL((url) => url.pathname === '/', { timeout: 15000 });
    expect((await page.request.post('/api/user/ai-consent', { data: {} })).ok()).toBeTruthy();

    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `折叠测试-${Date.now()}`, stage: 'junior_high', subjectKey: 'physics' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();
    const itemRes = await page.request.post('/api/error-items', {
        data: {
            subjectId: notebook.id,
            questionText: `折叠测试题目 ${Date.now() % 1000}`,
            answerText: 's = vt',
            analysis: '路程等于速度乘以时间。',
            knowledgePoints: ['匀速直线运动'],
        },
    });
    expect(itemRes.ok()).toBeTruthy();
    const item = await itemRes.json();

    await page.goto(`/error-items/${item.id}`);
    await expect(page.getByRole('heading', { name: '错题详情' })).toBeVisible({ timeout: 15000 });

    const answerCard = card(page, /参考答案|Reference Answer/);
    const analysisCard = card(page, /^解析$|^Analysis$/);
    await expect(answerCard).not.toContainText('s = vt');
    await expect(analysisCard).not.toContainText('路程等于速度乘以时间。');

    await answerCard.getByRole('button', { name: /展开|Expand/ }).first().click();
    await expect(answerCard).toContainText('s = vt');
    await analysisCard.getByRole('button', { name: /展开|Expand/ }).first().click();
    await expect(analysisCard).toContainText('路程等于速度乘以时间。');

    expect((await page.request.delete(`/api/error-items/${item.id}/delete`)).ok()).toBeTruthy();
    expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
});
