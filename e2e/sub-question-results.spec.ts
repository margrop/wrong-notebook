import { test, expect } from './support/fixtures';
import { questionCard } from './support/exam-flows';
import { openExamCreateDrawer } from './support/flows';

/** 原题直出试卷的多小问题目：逐问标记结果、得分汇总后写入整题记录 */
test('[E2E-M06] 试卷逐小问录入结果与得分汇总', async ({ page, scenario }) => {
    const a = await scenario.item('A', {
        questionText: '（1）求 x 的值；（2）求 y 的值。E2E',
        answerText: '（1）x = 1；（2）y = 2',
        subQuestions: JSON.stringify([
            { index: 1, stem: '求 x 的值', answer: 'x = 1' },
            { index: 2, stem: '求 y 的值', answer: 'y = 2' },
        ]),
    });

    await scenario.login(page);
    await openExamCreateDrawer(page, scenario.book.id);
    await page.getByRole('button', { name: '原题', exact: true }).click();
    await page.locator('#exam-count').fill('1');
    await page.getByRole('button', { name: '创建原题试卷', exact: true }).click();
    await page.waitForURL(/\/exams\/[^/]+$/);
    const id = new URL(page.url()).pathname.split('/').pop()!;
    const question = await scenario.db.examQuestion.findFirstOrThrow({ where: { paperId: id } });

    // 设置单题满分，便于逐问得分输入
    await page.request.patch(`/api/exams/${id}`, { data: { questionId: question.id, score: 5 } });
    await page.reload();
    await page.getByRole('button', { name: '录入结果', exact: true }).click();

    const card = questionCard(page, a.shortId!);
    await expect(card.getByText('第 1 小问', { exact: true })).toBeVisible();
    await expect(card.getByText('第 2 小问', { exact: true })).toBeVisible();
    await card.getByRole('radio', { name: '做对', exact: true }).first().click();
    await card.getByRole('radio', { name: '做错', exact: true }).nth(1).click();
    const scores = card.getByLabel('得分', { exact: true });
    await expect(scores).toHaveCount(2);
    await scores.nth(0).fill('2');
    await scores.nth(1).fill('1');
    await card.getByPlaceholder('记录该小问的错因或评语（选填）').fill('符号写反');
    await page.getByRole('button', { name: '保存结果', exact: true }).click();

    await expect.poll(async () => (await scenario.records()).length).toBe(1);
    const record = (await scenario.records())[0];
    expect(record).toMatchObject({ result: 'wrong', isCorrect: false, score: 3, source: 'exam' });
    expect(JSON.parse(record.subResults!)).toEqual([
        { index: 1, result: 'correct', score: 2, wrongAnswerText: null, mistakeAnalysis: null },
        { index: 2, result: 'wrong', score: 1, wrongAnswerText: null, mistakeAnalysis: '符号写反' },
    ]);
    await page.reload();
    await expect(page.getByText('第 1 次', { exact: true })).toBeVisible();
});

/** 顺序复习的多小问题目：逐问标记后整题汇总写入，错因随小问结果保存 */
test('[E2E-M07] 顺序复习逐小问标记结果', async ({ page, scenario }) => {
    const a = await scenario.item('A', {
        questionText: '（1）求 x 的值；（2）求 y 的值。E2E',
        answerText: '（1）x = 1；（2）y = 2',
        subQuestions: JSON.stringify([
            { index: 1, stem: '求 x 的值', answer: 'x = 1' },
            { index: 2, stem: '求 y 的值', answer: 'y = 2' },
        ]),
    });

    await scenario.login(page);
    // 三天前做错，第一轮复习已到期
    const takenAt = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const seeded = await page.request.post('/api/practice/record', {
        data: { errorItemId: a.id, result: 'wrong', source: 'manual', takenAt },
    });
    expect(seeded.ok()).toBeTruthy();

    await page.goto('/review');
    await page.getByRole('button', { name: '按顺序复习', exact: true }).click();
    await page.getByRole('button', { name: '开始复习', exact: true }).click();
    await page.getByRole('button', { name: '查看答案与解析', exact: true }).click();
    await expect(page.getByText('第 1 小问', { exact: true })).toBeVisible();
    await page.getByRole('radio', { name: '做对', exact: true }).first().click();
    await page.getByRole('radio', { name: '做错', exact: true }).nth(1).click();
    await page.getByPlaceholder('记录该小问的错因或评语（选填）').fill('符号写反');
    await page.getByRole('button', { name: '保存逐问结果并继续', exact: true }).click();

    await expect.poll(async () => (await scenario.records()).length).toBe(2);
    const record = (await scenario.records()).at(-1)!;
    expect(record).toMatchObject({ result: 'wrong', isCorrect: false, source: 'review' });
    expect(JSON.parse(record.subResults!)).toEqual([
        { index: 1, result: 'correct', score: null, wrongAnswerText: null, mistakeAnalysis: null },
        { index: 2, result: 'wrong', score: null, wrongAnswerText: null, mistakeAnalysis: '符号写反' },
    ]);
});
