// @vitest-environment node
/**
 * 错题本共享（真实 SQLite）：邀请/接受、读写角色、成员移除后的失效与用户隔离。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
    session: null as null | { user: { id: string; email: string; role: string }; expires: string },
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    scheduleMasteryEvaluation: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ get prisma() { return mocks.prisma; } }));
vi.mock('@/lib/logger', () => ({ createLogger: () => mocks.logger }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai' }));
vi.mock('@/lib/mastery', () => ({
    PRACTICE_RESULTS: ['correct', 'wrong', 'not_attempted'],
    getMasteryThreshold: vi.fn(async () => 50),
    scheduleMasteryEvaluation: mocks.scheduleMasteryEvaluation,
}));

import { GET as LIST_NOTEBOOKS } from '@/app/api/notebooks/route';
import { GET as GET_NOTEBOOK, PUT as RENAME_NOTEBOOK, DELETE as DELETE_NOTEBOOK } from '@/app/api/notebooks/[id]/route';
import { GET as LIST_SHARES, POST as INVITE, PATCH as UPDATE_ROLE, DELETE as REMOVE_SHARE } from '@/app/api/notebooks/[id]/shares/route';
import { GET as LIST_INVITATIONS, POST as RESPOND_INVITATION } from '@/app/api/notebooks/invitations/route';
import { GET as LIST_ITEMS } from '@/app/api/error-items/list/route';
import { GET as GET_ITEM, PUT as UPDATE_ITEM } from '@/app/api/error-items/[id]/route';
import { DELETE as DELETE_ITEM } from '@/app/api/error-items/[id]/delete/route';
import { POST as BATCH_DELETE } from '@/app/api/error-items/batch-delete/route';
import { POST as CREATE_EXAM } from '@/app/api/exams/route';
import { GET as REVIEW_DUE } from '@/app/api/review/due/route';
import { POST as RECORD_PRACTICE } from '@/app/api/practice/record/route';
import { PATCH as PATCH_PRACTICE_RECORD, DELETE as DELETE_PRACTICE_RECORD } from '@/app/api/practice/record/[id]/route';
import { POST as RECORD_EXAM_RESULTS } from '@/app/api/exams/[id]/results/route';
import { GET as GENERATE_PRACTICE_GET, POST as GENERATE_PRACTICE_POST } from '@/app/api/practice/generate/route';
import { GET as ANALYTICS } from '@/app/api/analytics/route';
import { GET as PRACTICE_STATS } from '@/app/api/stats/practice/route';
import { DELETE as CLEAR_ITEMS } from '@/app/api/error-items/clear/route';
import { DELETE as CLEAR_PRACTICE_STATS } from '@/app/api/stats/practice/clear/route';

let database: PrismaClient;
let directory: string;
let alice: { id: string; email: string };
let bob: { id: string; email: string };
let carol: { id: string; email: string };

const signInAs = (user: { id: string; email: string }) => {
    mocks.session = { user: { id: user.id, email: user.email, role: 'user' }, expires: '2099-01-01' };
};
const signInAsAdmin = (user: { id: string; email: string }) => {
    mocks.session = { user: { id: user.id, email: user.email, role: 'admin' }, expires: '2099-01-01' };
};
const json = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), 'wrong-notebook-sharing-test-'));
    const url = `file:${join(directory, 'test.db')}`;
    execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
        env: { ...process.env, DATABASE_URL: url },
        stdio: 'pipe',
    });
    database = new PrismaClient({ datasources: { db: { url } } });
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    vi.clearAllMocks();
    mocks.session = null;
    await database.notebookShare.deleteMany();
    await database.errorItem.deleteMany();
    await database.subject.deleteMany();
    await database.user.deleteMany();
    alice = await database.user.create({ data: { email: 'alice@example.com', password: 'x', name: 'Alice' } });
    bob = await database.user.create({ data: { email: 'bob@example.com', password: 'x', name: 'Bob' } });
    carol = await database.user.create({ data: { email: 'carol@example.com', password: 'x', name: 'Carol' } });
});

afterAll(async () => {
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

/** 所有者建错题本与错题，返回 id */
async function seedNotebook(ownerId: string, name = '共享数学') {
    const notebook = await database.subject.create({
        data: { userId: ownerId, name, stage: 'junior_high', subjectKey: 'math' },
    });
    const item = await database.errorItem.create({
        data: {
            userId: ownerId,
            subjectId: notebook.id,
            questionText: '共享题目',
            originalImageUrl: 'data:image/png;base64,AA==',
            shortId: notebook.id.slice(-6),
            // 三天前录入：今日复习应到期
            createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
        },
    });
    return { notebook, item };
}

describe('错题本共享', () => {
    it('邀请、接受、按角色读写、移除后立即失效', async () => {
        const { notebook, item } = await seedNotebook(alice.id);
        signInAs(alice);

        // 所有者邀请 Bob 只读
        const invited = await INVITE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ email: bob.email, role: 'read' })), params(notebook.id));
        expect(invited.status).toBe(201);
        const share = await invited.json();
        expect(share).toMatchObject({ memberId: bob.id, role: 'read', status: 'invited' });

        // Bob 看到邀请并接受
        signInAs(bob);
        const invitations = await (await LIST_INVITATIONS(new Request('http://localhost/api/notebooks/invitations'))).json();
        expect(invitations.invitations).toHaveLength(1);
        expect(invitations.invitations[0]).toMatchObject({ id: share.id, notebook: { id: notebook.id, ownerName: 'Alice' } });
        const accepted = await RESPOND_INVITATION(new Request('http://localhost/api/notebooks/invitations', json({ shareId: share.id, action: 'accept' })));
        expect(accepted.status).toBe(200);

        // 列表聚合共享错题本与题目，角色为只读
        const list = await (await LIST_ITEMS(new Request('http://localhost/api/error-items/list'))).json();
        expect(list.items.map((row: { id: string }) => row.id)).toEqual([item.id]);
        const notebooks = await (await LIST_NOTEBOOKS(new Request('http://localhost/api/notebooks'))).json();
        expect(notebooks).toContainEqual(expect.objectContaining({ id: notebook.id, role: 'read' }));

        // 只读成员可读详情（附带角色供前端隐藏写入口），但不能修改
        const detail = await GET_ITEM(new Request(`http://localhost/api/error-items/${item.id}`), params(item.id));
        expect(detail.status).toBe(200);
        expect(await detail.json()).toMatchObject({ id: item.id, role: 'read', canWrite: false });
        const denied = await UPDATE_ITEM(new Request(`http://localhost/api/error-items/${item.id}`, json({ questionText: '改题' })), params(item.id));
        expect(denied.status).toBe(403);

        // 所有者改为可编辑后，成员可写
        signInAs(alice);
        const updatedRole = await UPDATE_ROLE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ shareId: share.id, role: 'edit' })), params(notebook.id));
        expect(updatedRole.status).toBe(200);
        signInAs(bob);
        const updated = await UPDATE_ITEM(new Request(`http://localhost/api/error-items/${item.id}`, json({ questionText: '成员改题' })), params(item.id));
        expect(updated.status).toBe(200);
        expect((await database.errorItem.findUnique({ where: { id: item.id } }))?.questionText).toBe('成员改题');
        expect(await (await GET_ITEM(new Request(`http://localhost/api/error-items/${item.id}`), params(item.id))).json()).toMatchObject({ role: 'edit', canWrite: true });

        // 只读成员批量删除不生效
        signInAs(alice);
        await UPDATE_ROLE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ shareId: share.id, role: 'read' })), params(notebook.id));
        signInAs(bob);
        const batch = await (await BATCH_DELETE(new Request('http://localhost/api/error-items/batch-delete', json({ ids: [item.id] })))).json();
        expect(batch).toMatchObject({ deleted: 0, failed: [item.id] });
        expect(await database.errorItem.findUnique({ where: { id: item.id } })).not.toBeNull();

        // 所有者移除成员后，共享关系与访问同时失效
        signInAs(alice);
        const removed = await REMOVE_SHARE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares?shareId=${share.id}`), params(notebook.id));
        expect(removed.status).toBe(200);
        signInAs(bob);
        expect((await GET_NOTEBOOK(new Request(`http://localhost/api/notebooks/${notebook.id}`), params(notebook.id))).status).toBe(403);
        expect((await GET_ITEM(new Request(`http://localhost/api/error-items/${item.id}`), params(item.id))).status).toBe(403);
        const afterRemoval = await (await LIST_ITEMS(new Request('http://localhost/api/error-items/list'))).json();
        expect(afterRemoval.items).toHaveLength(0);
    });

    it('成员录入的题在移除共享后归错题本所有，清空只删除自有错题本', async () => {
        const { notebook, item } = await seedNotebook(alice.id);
        signInAs(alice);
        const invited = await (await INVITE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ email: bob.email, role: 'edit' })), params(notebook.id))).json();
        signInAs(bob);
        await RESPOND_INVITATION(new Request('http://localhost/api/notebooks/invitations', json({ shareId: invited.id, action: 'accept' })));

        // 可编辑成员在他人错题本录入题目
        const memberItem = await database.errorItem.create({
            data: {
                userId: bob.id, subjectId: notebook.id, questionText: 'Bob 在 Alice 本录入',
                originalImageUrl: 'data:image/png;base64,AA==',
            },
        });
        expect((await GET_ITEM(new Request(`http://localhost/api/error-items/${memberItem.id}`), params(memberItem.id))).status).toBe(200);
        expect((await (await LIST_ITEMS(new Request('http://localhost/api/error-items/list'))).json()).items)
            .toContainEqual(expect.objectContaining({ id: memberItem.id }));

        // 所有者移除成员后，成员录入的题不再归其所有
        signInAs(alice);
        const removed = await REMOVE_SHARE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares?shareId=${invited.id}`), params(notebook.id));
        expect(removed.status).toBe(200);
        signInAs(bob);
        expect((await GET_ITEM(new Request(`http://localhost/api/error-items/${memberItem.id}`), params(memberItem.id))).status).toBe(403);
        expect((await UPDATE_ITEM(new Request(`http://localhost/api/error-items/${memberItem.id}`, json({ questionText: '前成员改题' })), params(memberItem.id))).status).toBe(403);
        expect((await (await LIST_ITEMS(new Request('http://localhost/api/error-items/list'))).json()).items).toHaveLength(0);
        expect((await (await ANALYTICS(new Request('http://localhost/api/analytics'))).json()).totalErrors).toBe(0);

        // 所有者仍能看到成员录入的题
        signInAs(alice);
        expect((await (await LIST_ITEMS(new Request('http://localhost/api/error-items/list'))).json()).items.map((row: { id: string }) => row.id))
            .toEqual(expect.arrayContaining([item.id, memberItem.id]));

        // 前成员清空数据：删除自己的无错题本旧题与自有错题本题目，不动他人错题本中的题
        const bobNotebook = await database.subject.create({
            data: { userId: bob.id, name: 'Bob 数学', stage: 'junior_high', subjectKey: 'math' },
        });
        const bobLegacy = await database.errorItem.create({
            data: { userId: bob.id, subjectId: null, questionText: 'Bob 旧题', originalImageUrl: 'data:image/png;base64,AA==' },
        });
        const bobOwnItem = await database.errorItem.create({
            data: { userId: bob.id, subjectId: bobNotebook.id, questionText: 'Bob 自有题', originalImageUrl: 'data:image/png;base64,AA==' },
        });
        signInAs(bob);
        expect((await CLEAR_ITEMS()).status).toBe(200);
        expect(await database.errorItem.findUnique({ where: { id: bobLegacy.id } })).toBeNull();
        expect(await database.errorItem.findUnique({ where: { id: bobOwnItem.id } })).toBeNull();
        expect(await database.errorItem.findUnique({ where: { id: memberItem.id } })).not.toBeNull();

        // 所有者清空时删除自有错题本中的全部题目（含成员录入），不影响他人的自有错题本
        const bobOwnAfterClear = await database.errorItem.create({
            data: { userId: bob.id, subjectId: bobNotebook.id, questionText: 'Bob 清空后新增', originalImageUrl: 'data:image/png;base64,AA==' },
        });
        signInAs(alice);
        expect((await CLEAR_ITEMS()).status).toBe(200);
        expect(await database.errorItem.findUnique({ where: { id: item.id } })).toBeNull();
        expect(await database.errorItem.findUnique({ where: { id: memberItem.id } })).toBeNull();
        expect(await database.errorItem.findUnique({ where: { id: bobOwnAfterClear.id } })).not.toBeNull();
    });

    it('非成员访问返回 403，其他用户列表保持隔离', async () => {
        const { notebook, item } = await seedNotebook(alice.id);
        const own = await seedNotebook(carol.id, 'Carol 数学');

        signInAs(carol);
        expect((await GET_NOTEBOOK(new Request(`http://localhost/api/notebooks/${notebook.id}`), params(notebook.id))).status).toBe(403);
        expect((await GET_ITEM(new Request(`http://localhost/api/error-items/${item.id}`), params(item.id))).status).toBe(403);
        const list = await (await LIST_ITEMS(new Request('http://localhost/api/error-items/list'))).json();
        expect(list.items.map((row: { id: string }) => row.id)).toEqual([own.item.id]);
    });

    it('只有所有者可改名和删除；成员退出后失去访问', async () => {
        const { notebook } = await seedNotebook(alice.id);
        signInAs(alice);
        const invited = await (await INVITE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ email: bob.email, role: 'edit' })), params(notebook.id))).json();
        signInAs(bob);
        await RESPOND_INVITATION(new Request('http://localhost/api/notebooks/invitations', json({ shareId: invited.id, action: 'accept' })));

        const rename = await RENAME_NOTEBOOK(new Request(`http://localhost/api/notebooks/${notebook.id}`, json({ name: '改名' })), params(notebook.id));
        expect(rename.status).toBe(403);
        const remove = await DELETE_NOTEBOOK(new Request(`http://localhost/api/notebooks/${notebook.id}`), params(notebook.id));
        expect(remove.status).toBe(403);

        // 成员主动退出
        const detail = await (await GET_NOTEBOOK(new Request(`http://localhost/api/notebooks/${notebook.id}`), params(notebook.id))).json();
        const left = await REMOVE_SHARE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares?shareId=${detail.shareId}`), params(notebook.id));
        expect(left.status).toBe(200);
        expect((await GET_NOTEBOOK(new Request(`http://localhost/api/notebooks/${notebook.id}`), params(notebook.id))).status).toBe(403);
    });

    it('邀请重复返回冲突，已接受后列出成员', async () => {
        const { notebook } = await seedNotebook(alice.id);
        signInAs(alice);
        const first = await INVITE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ email: bob.email, role: 'read' })), params(notebook.id));
        const share = await first.json();
        signInAs(bob);
        await RESPOND_INVITATION(new Request('http://localhost/api/notebooks/invitations', json({ shareId: share.id, action: 'accept' })));

        signInAs(alice);
        const duplicate = await INVITE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ email: bob.email, role: 'edit' })), params(notebook.id));
        expect(duplicate.status).toBe(409);
        const members = await (await LIST_SHARES(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`), params(notebook.id))).json();
        expect(members.shares).toContainEqual(expect.objectContaining({ memberId: bob.id, status: 'active', memberName: 'Bob' }));
    });

    it('练习生成接口按错题本角色判断：只读成员可访问，被移除后返回 404', async () => {
        const { notebook, item } = await seedNotebook(alice.id);
        signInAs(alice);
        const invited = await (await INVITE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ email: bob.email, role: 'read' })), params(notebook.id))).json();
        signInAs(bob);
        await RESPOND_INVITATION(new Request('http://localhost/api/notebooks/invitations', json({ shareId: invited.id, action: 'accept' })));

        // 只读成员可读取暂存题并进入生成流程（题库为空时返回 BANK_NO_MATCH 而非 404）
        const read = await GENERATE_PRACTICE_GET(new Request(`http://localhost/api/practice/generate?errorItemId=${item.id}`));
        expect(read.status).toBe(200);
        const generated = await GENERATE_PRACTICE_POST(new Request('http://localhost/api/practice/generate', json({ errorItemId: item.id, source: 'bank' })));
        expect(generated.status).toBe(400);
        expect(await generated.json()).toMatchObject({ message: 'BANK_NO_MATCH' });

        signInAs(alice);
        const removed = await REMOVE_SHARE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares?shareId=${invited.id}`), params(notebook.id));
        expect(removed.status).toBe(200);
        signInAs(bob);
        expect((await GENERATE_PRACTICE_GET(new Request(`http://localhost/api/practice/generate?errorItemId=${item.id}`))).status).toBe(404);
        expect((await GENERATE_PRACTICE_POST(new Request('http://localhost/api/practice/generate', json({ errorItemId: item.id, source: 'bank' })))).status).toBe(404);
    });

    it('只读与被移除成员改删练习记录、试卷录分不触发掌握度评估', async () => {
        const { notebook, item } = await seedNotebook(alice.id);
        signInAs(alice);
        const invited = await (await INVITE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ email: bob.email, role: 'read' })), params(notebook.id))).json();
        signInAs(bob);
        await RESPOND_INVITATION(new Request('http://localhost/api/notebooks/invitations', json({ shareId: invited.id, action: 'accept' })));

        const masteryFields = { masteryProbability: true, masteryLevel: true, masterySource: true, masteryReason: true, masteryEvaluatedAt: true } as const;
        const masteryBefore = await database.errorItem.findUnique({ where: { id: item.id }, select: masteryFields });

        // 只读成员录入并人工修正自己的练习记录：记录可写，但错题掌握度不被评估
        const recorded = await RECORD_PRACTICE(new Request('http://localhost/api/practice/record', json({
            errorItemId: item.id, result: 'wrong', source: 'practice',
        })));
        expect(recorded.status).toBe(200);
        const record = await database.practiceRecord.findFirstOrThrow({ where: { errorItemId: item.id, userId: bob.id }, select: { id: true } });
        mocks.scheduleMasteryEvaluation.mockClear();
        const patched = await PATCH_PRACTICE_RECORD(new Request(`http://localhost/api/practice/record/${record.id}`, {
            method: 'PATCH', body: JSON.stringify({ result: 'correct' }), headers: { 'Content-Type': 'application/json' },
        }), params(record.id));
        expect(patched.status).toBe(200);
        expect(mocks.scheduleMasteryEvaluation).not.toHaveBeenCalled();

        // 只读成员组卷后，被移除再录分：录分写入自己的试卷记录，但不触发所有者错题评估
        const created = await CREATE_EXAM(new Request('http://localhost/api/exams', json({
            subjectIds: [notebook.id], scope: 'all', count: 1, mode: 'original',
        })));
        expect(created.status).toBe(201);
        const paper: { id: string } = await created.json();
        const question = await database.examQuestion.findFirstOrThrow({ where: { paperId: paper.id }, select: { id: true } });

        signInAs(alice);
        const removed = await REMOVE_SHARE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares?shareId=${invited.id}`), params(notebook.id));
        expect(removed.status).toBe(200);
        signInAs(bob);
        mocks.scheduleMasteryEvaluation.mockClear();
        const results = await RECORD_EXAM_RESULTS(new Request(`http://localhost/api/exams/${paper.id}/results`, json({
            results: [{ questionId: question.id, result: 'correct' }],
        })), params(paper.id));
        expect(results.status).toBe(200);
        expect(mocks.scheduleMasteryEvaluation).not.toHaveBeenCalled();

        // 被移除成员仍可改删自己的历史练习记录，但不触发掌握度评估
        const patchedAfterRemoval = await PATCH_PRACTICE_RECORD(new Request(`http://localhost/api/practice/record/${record.id}`, {
            method: 'PATCH', body: JSON.stringify({ result: 'wrong' }), headers: { 'Content-Type': 'application/json' },
        }), params(record.id));
        expect(patchedAfterRemoval.status).toBe(200);
        expect(mocks.scheduleMasteryEvaluation).not.toHaveBeenCalled();
        const deleted = await DELETE_PRACTICE_RECORD(new Request(`http://localhost/api/practice/record/${record.id}`), params(record.id));
        expect(deleted.status).toBe(200);
        expect(mocks.scheduleMasteryEvaluation).not.toHaveBeenCalled();

        expect(await database.errorItem.findUnique({ where: { id: item.id }, select: masteryFields })).toEqual(masteryBefore);
    });

    it('共享错题本可用于组卷、复习、练习与统计，并发编辑返回冲突', async () => {
        const { notebook, item } = await seedNotebook(alice.id);
        signInAs(alice);
        const invited = await (await INVITE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ email: bob.email, role: 'read' })), params(notebook.id))).json();
        signInAs(bob);
        await RESPOND_INVITATION(new Request('http://localhost/api/notebooks/invitations', json({ shareId: invited.id, action: 'accept' })));

        // 只读成员可从共享错题本组卷（原题直出，不调用 AI）
        const created = await CREATE_EXAM(new Request('http://localhost/api/exams', json({
            subjectIds: [notebook.id], scope: 'all', count: 1, mode: 'original',
        })));
        expect(created.status).toBe(201);
        const paper = await created.json();
        const question = await database.examQuestion.findFirst({
            where: { paperId: paper.id },
            select: { errorItemId: true, sourceShortId: true },
        });
        expect(question).toMatchObject({ errorItemId: item.id, sourceShortId: item.shortId });
        expect((await database.examPaper.findUnique({ where: { id: paper.id } }))?.userId).toBe(bob.id);

        // 今日复习包含共享错题
        const due = await (await REVIEW_DUE(new Request('http://localhost/api/review/due'))).json();
        expect(due.items.map((row: { id: string }) => row.id)).toContain(item.id);

        // 只读成员可记录自己的作答，记录归属成员而非所有者
        const masteryFields = { masteryProbability: true, masteryLevel: true, masterySource: true, masteryReason: true, masteryEvaluatedAt: true } as const;
        const masteryBefore = await database.errorItem.findUnique({ where: { id: item.id }, select: masteryFields });
        const recorded = await RECORD_PRACTICE(new Request('http://localhost/api/practice/record', json({
            errorItemId: item.id, result: 'correct', source: 'review',
        })));
        expect(recorded.status).toBe(200);
        const record = await database.practiceRecord.findFirst({ where: { errorItemId: item.id } });
        expect(record).toMatchObject({ userId: bob.id, errorItemId: item.id, result: 'correct' });
        // 只读成员不改写所有者的掌握度
        expect(await database.errorItem.findUnique({ where: { id: item.id }, select: masteryFields })).toEqual(masteryBefore);

        // 统计可按共享错题本筛选，且不串入他人的私有错题本
        const analytics = await (await ANALYTICS(new Request(`http://localhost/api/analytics?subjectId=${notebook.id}`))).json();
        expect(analytics.totalErrors).toBe(1);
        const practiceStats = await (await PRACTICE_STATS(new Request(`http://localhost/api/stats/practice?subjectId=${notebook.id}&range=all`))).json();
        expect(practiceStats.overallStats.total).toBe(1);

        // 所有者改为可编辑后，两人同时编辑同一题：过期版本返回 409，重新读取后可保存
        signInAs(alice);
        await UPDATE_ROLE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ shareId: invited.id, role: 'edit' })), params(notebook.id));
        signInAs(bob);
        // 可编辑成员的复习作答仍更新错题掌握度
        expect((await RECORD_PRACTICE(new Request('http://localhost/api/practice/record', json({
            errorItemId: item.id, result: 'correct', source: 'review',
        })))).status).toBe(200);
        expect(await database.errorItem.findUnique({
            where: { id: item.id }, select: { masteryProbability: true, masteryLevel: true },
        })).toMatchObject({ masteryProbability: 1, masteryLevel: 2 });
        const stale = await (await GET_ITEM(new Request(`http://localhost/api/error-items/${item.id}`), params(item.id))).json();
        signInAs(alice);
        expect((await UPDATE_ITEM(new Request(`http://localhost/api/error-items/${item.id}`, json({ questionText: '所有者改题' })), params(item.id))).status).toBe(200);
        signInAs(bob);
        const conflictResponse = await UPDATE_ITEM(new Request(`http://localhost/api/error-items/${item.id}`, json({
            questionText: '成员旧版改题', expectedUpdatedAt: stale.updatedAt,
        })), params(item.id));
        expect(conflictResponse.status).toBe(409);
        const current = await (await GET_ITEM(new Request(`http://localhost/api/error-items/${item.id}`), params(item.id))).json();
        const saved = await UPDATE_ITEM(new Request(`http://localhost/api/error-items/${item.id}`, json({
            questionText: '成员新版改题', expectedUpdatedAt: current.updatedAt,
        })), params(item.id));
        expect(saved.status).toBe(200);
    });

    it('同一 expectedUpdatedAt 并发提交时仅一条成功，另一条返回 409', async () => {
        const { item } = await seedNotebook(alice.id);
        signInAs(alice);
        const before = await database.errorItem.findUnique({
            where: { id: item.id },
            select: { updatedAt: true },
        });
        const expectedUpdatedAt = before!.updatedAt.toISOString();
        const update = (questionText: string) => UPDATE_ITEM(new Request(`http://localhost/api/error-items/${item.id}`, json({
            questionText, expectedUpdatedAt,
        })), params(item.id));

        const [first, second] = await Promise.all([update('并发提交 A'), update('并发提交 B')]);
        const statuses = [first.status, second.status].sort((a, b) => a - b);
        expect(statuses).toEqual([200, 409]);
        const conflictBody = await (first.status === 409 ? first : second).json();
        expect(conflictBody.message).toBe('ITEM_UPDATED_BY_OTHER');
        const stored = await database.errorItem.findUnique({ where: { id: item.id }, select: { questionText: true } });
        expect(['并发提交 A', '并发提交 B']).toContain(stored?.questionText);
    });

    it('清空练习历史时重置无剩余记录的错题并重新评估仍有记录的共享错题', async () => {
        const { notebook, item } = await seedNotebook(alice.id);
        const sharedItem = await database.errorItem.create({
            data: {
                userId: alice.id,
                subjectId: notebook.id,
                questionText: '仍有成员记录的共享题',
                shortId: 'clear6',
                originalImageUrl: 'data:image/png;base64,AA==',
            },
        });
        await database.practiceRecord.createMany({
            data: [
                { userId: alice.id, errorItemId: item.id, result: 'correct' },
                { userId: bob.id, errorItemId: item.id, result: 'correct' },
                { userId: alice.id, errorItemId: sharedItem.id, result: 'wrong' },
            ],
        });
        await database.errorItem.updateMany({
            where: { id: { in: [item.id, sharedItem.id] } },
            data: { masteryLevel: 2, masteryProbability: 1, masteryReason: '已掌握', masterySource: 'rule' },
        });

        signInAs(alice);
        const response = await CLEAR_PRACTICE_STATS();
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body.count).toBe(2);
        // 共享题仍有 Bob 的记录：只重置 alice 独占的题，共享题交给后台重新评估
        expect(body.masteryResetCount).toBe(1);
        expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith([item.id]);
        expect(await database.practiceRecord.findMany({ where: { userId: alice.id } })).toHaveLength(0);
        expect(await database.practiceRecord.findMany({ where: { userId: bob.id } })).toHaveLength(1);
        expect(await database.errorItem.findUnique({
            where: { id: sharedItem.id },
            select: { masteryLevel: true, masteryProbability: true, masteryReason: true, masterySource: true, masteryEvaluatedAt: true },
        })).toEqual({ masteryLevel: 0, masteryProbability: null, masteryReason: null, masterySource: null, masteryEvaluatedAt: null });
        expect(await database.errorItem.findUnique({
            where: { id: item.id },
            select: { masteryLevel: true, masteryProbability: true, masteryReason: true, masterySource: true },
        })).toMatchObject({ masteryLevel: 2, masteryProbability: 1, masteryReason: '已掌握', masterySource: 'rule' });
    });

    it('共享 edit 成员可编辑但不可删除，所有者与管理员可删除', async () => {
        const { notebook, item } = await seedNotebook(alice.id);
        signInAs(alice);
        const invited = await (await INVITE(new Request(`http://localhost/api/notebooks/${notebook.id}/shares`, json({ email: bob.email, role: 'edit' })), params(notebook.id))).json();
        signInAs(bob);
        await RESPOND_INVITATION(new Request('http://localhost/api/notebooks/invitations', json({ shareId: invited.id, action: 'accept' })));

        // edit 成员可写，但单题与批量删除均只删自己的题：共享题被拒绝
        expect((await UPDATE_ITEM(new Request(`http://localhost/api/error-items/${item.id}`, json({ questionText: '成员编辑' })), params(item.id))).status).toBe(200);
        expect((await DELETE_ITEM(new Request(`http://localhost/api/error-items/${item.id}`), params(item.id))).status).toBe(403);
        const batch = await (await BATCH_DELETE(new Request('http://localhost/api/error-items/batch-delete', json({ ids: [item.id] })))).json();
        expect(batch).toMatchObject({ deleted: 0, failed: [item.id] });

        signInAs(alice);
        expect((await DELETE_ITEM(new Request(`http://localhost/api/error-items/${item.id}`), params(item.id))).status).toBe(200);

        // 管理员可删除其他用户的错题、错题本与批量选中项
        const { notebook: adminNotebook, item: adminItem } = await seedNotebook(alice.id, '管理员测试本');
        await database.user.update({ where: { id: carol.id }, data: { role: 'admin' } });
        signInAsAdmin(carol);
        expect((await DELETE_ITEM(new Request(`http://localhost/api/error-items/${adminItem.id}`), params(adminItem.id))).status).toBe(200);
        const emptyNotebook = await database.subject.create({
            data: { userId: alice.id, name: '空本', stage: 'junior_high', subjectKey: 'math' },
        });
        expect((await DELETE_NOTEBOOK(new Request(`http://localhost/api/notebooks/${emptyNotebook.id}`), params(emptyNotebook.id))).status).toBe(200);
        const adminBatchItem = await database.errorItem.create({
            data: { userId: alice.id, subjectId: adminNotebook.id, questionText: '批量删除题', shortId: 'del6', originalImageUrl: 'data:image/png;base64,AA==' },
        });
        const adminBatch = await (await BATCH_DELETE(new Request('http://localhost/api/error-items/batch-delete', json({ ids: [adminBatchItem.id] })))).json();
        expect(adminBatch).toMatchObject({ deleted: 1, failed: [] });
    });
});
