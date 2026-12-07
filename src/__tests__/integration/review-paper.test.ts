// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ directory: '', databaseUrl: '' }));

vi.mock('@/lib/prisma', async () => {
    const { PrismaClient } = await import('@prisma/client');
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    state.directory = mkdtempSync(join(tmpdir(), 'review-paper-'));
    state.databaseUrl = `file:${join(state.directory, 'test.db')}`;
    return { prisma: new PrismaClient({ datasources: { db: { url: state.databaseUrl } } }) };
});
vi.mock('next-auth', () => ({
    getServerSession: vi.fn(async () => ({ user: { email: 'review@example.com' }, expires: '2099-01-01' })),
}));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai' }));
vi.mock('@/lib/mastery', async () => {
    const actual = await vi.importActual<typeof import('@/lib/mastery')>('@/lib/mastery');
    return { ...actual, scheduleMasteryEvaluation: vi.fn() };
});

import { GET as getDue } from '@/app/api/review/due/route';
import { POST as createReviewPaper } from '@/app/api/review/paper/route';
import { POST as recordResults } from '@/app/api/exams/[id]/results/route';
import { prisma } from '@/lib/prisma';

const postPaper = (body: unknown) => createReviewPaper(new Request('http://localhost/api/review/paper', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
}));

describe('今日复习一键生成纸质复习卷（真实 SQLite）', () => {
    beforeAll(async () => {
        execFileSync(process.execPath, [path.resolve('node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate'], {
            env: { ...process.env, DATABASE_URL: state.databaseUrl },
            stdio: 'pipe',
        });
        await prisma.$transaction([
            prisma.user.create({ data: { id: 'u1', email: 'review@example.com', password: 'unused-test-hash' } }),
            prisma.subject.create({ data: { id: 'sub-math', name: '数学', userId: 'u1' } }),
        ]);
    }, 30_000);

    beforeEach(async () => {
        await prisma.$transaction([
            prisma.practiceRecord.deleteMany(),
            prisma.examPaper.deleteMany(),
            prisma.errorItem.deleteMany(),
            prisma.aiUsage.deleteMany(),
        ]);
    });

    afterAll(async () => {
        await prisma.$disconnect();
        await rm(state.directory, { recursive: true, force: true });
    });

    it('按到期顺序原题直出建卷，跳过无文字题干，不消耗 AI 额度，且录分后才推进复习计划', async () => {
        const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        await prisma.errorItem.createMany({
            data: [
                {
                    id: 'due-oldest',
                    shortId: 'OLD001',
                    userId: 'u1',
                    subjectId: 'sub-math',
                    originalImageUrl: '',
                    questionText: '最早到期的题：1 + 1 = ?',
                    answerText: '2',
                    analysis: '基础加法',
                    createdAt: daysAgo(10),
                },
                {
                    id: 'due-no-text',
                    shortId: 'IMG001',
                    userId: 'u1',
                    subjectId: 'sub-math',
                    originalImageUrl: 'data:image/png;base64,AA==',
                    questionText: '   ',
                    createdAt: daysAgo(8),
                },
                {
                    id: 'due-second',
                    shortId: 'SEC001',
                    userId: 'u1',
                    subjectId: 'sub-math',
                    originalImageUrl: '',
                    questionText: '第二道到期题：2 + 3 = ?',
                    answerText: '5',
                    createdAt: daysAgo(5),
                },
                {
                    id: 'not-due',
                    shortId: 'NEW001',
                    userId: 'u1',
                    subjectId: 'sub-math',
                    originalImageUrl: '',
                    questionText: '刚录入未到期的题',
                    answerText: '0',
                    createdAt: new Date(),
                },
            ],
        });

        // 生成纸质复习卷（最多取 2 题）
        const createRes = await postPaper({ count: 2, language: 'zh' });
        expect(createRes.status).toBe(201);
        const created = await createRes.json();
        expect(created).toMatchObject({
            questionCount: 2,
            requestedCount: 2,
            skippedNoTextCount: 1,
        });

        // 验证不消耗 AI 额度，且试卷为 original/ready，题目顺序与到期顺序一致
        expect(await prisma.aiUsage.count()).toBe(0);
        const paper = await prisma.examPaper.findUnique({
            where: { id: created.id },
            include: { questions: { orderBy: { order: 'asc' } } },
        });
        expect(paper?.mode).toBe('original');
        expect(paper?.status).toBe('ready');
        expect(paper?.questions.map((q) => q.errorItemId)).toEqual(['due-oldest', 'due-second']);

        // 创建试卷本身不应推进复习计划：两道题仍在今日待复习中
        const dueBefore = await (await getDue(new Request('http://localhost/api/review/due'))).json();
        expect(dueBefore.items.map((item: { id: string }) => item.id)).toEqual(['due-oldest', 'due-no-text', 'due-second']);

        // 录入试卷作答结果（第一题做对）
        const recordRes = await recordResults(
            new Request(`http://localhost/api/exams/${created.id}/results`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    results: [{ questionId: paper!.questions[0].id, result: 'correct' }],
                }),
            }),
            { params: Promise.resolve({ id: created.id }) },
        );
        expect(recordRes.status).toBe(200);

        // 录分后第一题已推进到下一轮间隔，不再出现在今日待复习列表中；第二题仍待复习
        const dueAfter = await (await getDue(new Request('http://localhost/api/review/due'))).json();
        expect(dueAfter.items.map((item: { id: string }) => item.id)).toEqual(['due-no-text', 'due-second']);
    });

    it('全部到期题都缺少文字题干时返回 NO_PRINTABLE_DUE_ITEMS', async () => {
        await prisma.errorItem.create({
            data: {
                id: 'only-image',
                shortId: 'IMG002',
                userId: 'u1',
                subjectId: 'sub-math',
                originalImageUrl: 'data:image/png;base64,AA==',
                questionText: null,
                createdAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
            },
        });

        const res = await postPaper({ count: 10 });
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ message: 'NO_PRINTABLE_DUE_ITEMS' });
    });

    it('没有到期错题时返回 NO_DUE_ITEMS', async () => {
        const res = await postPaper({ count: 10 });
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ message: 'NO_DUE_ITEMS' });
    });
});
