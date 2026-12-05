// @vitest-environment node
/**
 * 真题库导入：名称唯一约束、题库与题目同一事务、并发重名与重命名冲突。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
    getServerSession: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ get prisma() { return mocks.prisma; } }));
vi.mock('@/lib/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock('next-auth', () => ({ getServerSession: mocks.getServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import { PATCH } from '@/app/api/question-banks/[id]/route';
import { PATCH as BATCH_PATCH } from '@/app/api/question-banks/[id]/questions/route';
import { importQuestionBank } from '@/lib/question-bank/import';
import type { ParsedBankFile } from '@/lib/question-bank/types';

const admin = { user: { id: 'admin-1', email: 'admin@localhost', role: 'admin' }, expires: '2099-01-01' };

const bankFile = (title: string): ParsedBankFile => ({
    meta: {
        id: 'pkg-1',
        title,
        stage: 'primary',
        subject: 'math',
        grades: [1],
        count: 1,
        tagged: false,
        source: 'test',
        license: 'test',
    },
    questions: [{
        externalId: 'q1',
        stage: 'primary',
        subjectKey: 'math',
        grade: 1,
        semester: '上',
        questionType: null,
        difficultyStars: null,
        text: '1 + 1 = ?',
        material: null,
        optionsJson: null,
        answer: '2',
        analysis: null,
        knowledgePoints: ['加法'],
        source: null,
        figureSvg: null,
    }],
});

let database: PrismaClient;
let directory: string;

beforeAll(() => {
    // 只在系统临时目录执行迁移和真实数据库读写。
    directory = mkdtempSync(join(tmpdir(), 'wrong-notebook-bank-import-'));
    const url = `file:${join(directory, 'test.db')}`;
    execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
        env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe',
    });
    database = new PrismaClient({ datasources: { db: { url } } });
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue(admin);
    await database.bankQuestion.deleteMany();
    await database.questionBank.deleteMany();
    await database.user.deleteMany();
    await database.user.create({
        data: { id: 'admin-1', email: 'admin@localhost', name: 'Admin', role: 'admin', isActive: true, password: 'x' },
    });
});

afterAll(async () => {
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

describe('importQuestionBank', () => {
    it('同名题库只能导入一次，后续返回 BANK_NAME_EXISTS', async () => {
        const user = await database.user.create({
            data: { id: 'user-1', email: 'bank@localhost', name: 'User', role: 'user', password: 'x' },
        });

        const first = await importQuestionBank({ user, file: bankFile('同名题库') });
        expect(first.ok).toBe(true);
        if (first.ok) expect(first.result.bank.questionCount).toBe(1);

        const second = await importQuestionBank({ user, file: bankFile('同名题库') });
        expect(second).toEqual({ ok: false, code: 'BANK_NAME_EXISTS', message: '同名题库' });
        expect(await database.questionBank.count()).toBe(1);
        expect(await database.bankQuestion.count()).toBe(1);
    });

    it('题目写入失败时题库整体回滚，名称不被空壳占用', async () => {
        const user = await database.user.create({
            data: { id: 'user-1', email: 'bank@localhost', name: 'User', role: 'user', password: 'x' },
        });
        await database.$executeRawUnsafe('CREATE TRIGGER "fail_bank_question" BEFORE INSERT ON "BankQuestion" BEGIN SELECT RAISE(ABORT, \'simulated write failure\'); END;');
        try {
            await expect(importQuestionBank({ user, file: bankFile('回滚题库') })).rejects.toThrow();
        } finally {
            await database.$executeRawUnsafe('DROP TRIGGER "fail_bank_question"');
        }

        expect(await database.questionBank.count()).toBe(0);
        expect(await database.bankQuestion.count()).toBe(0);

        // 回滚后名称未被占用，可重新导入
        const retry = await importQuestionBank({ user, file: bankFile('回滚题库') });
        expect(retry.ok).toBe(true);
        expect(await database.bankQuestion.count()).toBe(1);
    });

    it('先查后建窗口内撞唯一约束时按重名返回，而不是抛错', async () => {
        const user = await database.user.create({
            data: { id: 'user-1', email: 'bank@localhost', name: 'User', role: 'user', password: 'x' },
        });
        await database.questionBank.create({
            data: { id: 'existing', name: '并发题库', stage: 'primary', questionCount: 1 },
        });

        // 模拟并发导入时前置查询尚未看到刚提交的同名题库
        const findFirst = vi.spyOn(database.questionBank, 'findFirst').mockResolvedValue(null);
        try {
            const outcome = await importQuestionBank({ user, file: bankFile('并发题库') });
            expect(outcome).toEqual({ ok: false, code: 'BANK_NAME_EXISTS', message: '并发题库' });
        } finally {
            findFirst.mockRestore();
        }
        expect(await database.questionBank.count()).toBe(1);
    });
});

describe('PATCH /api/question-banks/:id', () => {
    it('重命名为已存在名称返回 409 BANK_NAME_EXISTS', async () => {
        await database.questionBank.create({
            data: { id: 'bank-a', name: '题库甲', stage: 'primary' },
        });
        await database.questionBank.create({
            data: { id: 'bank-b', name: '题库乙', stage: 'primary' },
        });

        const response = await PATCH(
            new Request('http://localhost/api/question-banks/bank-b', {
                method: 'PATCH',
                body: JSON.stringify({ name: '题库甲' }),
                headers: { 'Content-Type': 'application/json' },
            }),
            { params: Promise.resolve({ id: 'bank-b' }) }
        );

        expect(response.status).toBe(409);
        expect(await response.json()).toMatchObject({ message: 'BANK_NAME_EXISTS' });
    });

    it('并发重命名撞唯一约束时返回 409，而不是 500', async () => {
        await database.questionBank.create({
            data: { id: 'bank-a', name: '题库甲', stage: 'primary' },
        });
        await database.questionBank.create({
            data: { id: 'bank-b', name: '题库乙', stage: 'primary' },
        });

        const findFirst = vi.spyOn(database.questionBank, 'findFirst').mockResolvedValue(null);
        try {
            const response = await PATCH(
                new Request('http://localhost/api/question-banks/bank-b', {
                    method: 'PATCH',
                    body: JSON.stringify({ name: '题库甲' }),
                    headers: { 'Content-Type': 'application/json' },
                }),
                { params: Promise.resolve({ id: 'bank-b' }) }
            );
            expect(response.status).toBe(409);
        } finally {
            findFirst.mockRestore();
        }
    });
});

describe('PATCH /api/question-banks/:id/questions 批量编辑', () => {
    it('只更新选中题目和显式字段，未勾选字段保持原值', async () => {
        await database.questionBank.create({
            data: { id: 'bank-batch', name: '批量题库', stage: 'primary', questionCount: 3 },
        });
        await database.bankQuestion.createMany({
            data: [
                { id: 'q1', bankId: 'bank-batch', stage: 'primary', text: '题1', grade: 1, source: null, knowledgePoints: '["旧"]' },
                { id: 'q2', bankId: 'bank-batch', stage: 'primary', text: '题2', grade: 1, source: null, knowledgePoints: '["旧"]' },
                { id: 'q3', bankId: 'bank-batch', stage: 'primary', text: '题3', grade: 1, source: null, knowledgePoints: '["旧"]' },
            ],
        });

        const response = await BATCH_PATCH(
            new Request('http://localhost/api/question-banks/bank-batch/questions', {
                method: 'PATCH',
                body: JSON.stringify({
                    ids: ['q1', 'q2'],
                    grade: 3,
                    semester: '上',
                    subjectKey: 'math',
                    questionType: 'single_choice',
                    difficultyStars: 4,
                    source: '期中卷',
                    knowledgePoints: ['分数', '小数'],
                }),
                headers: { 'Content-Type': 'application/json' },
            }),
            { params: Promise.resolve({ id: 'bank-batch' }) }
        );

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ updated: 2 });

        const updated = await database.bankQuestion.findUnique({ where: { id: 'q1' } });
        expect(updated).toMatchObject({
            grade: 3,
            semester: '上',
            subjectKey: 'math',
            questionType: 'single_choice',
            difficultyStars: 4,
            source: '期中卷',
        });
        expect(JSON.parse(updated!.knowledgePoints ?? '[]')).toEqual(['分数', '小数']);

        const untouched = await database.bankQuestion.findUnique({ where: { id: 'q3' } });
        expect(untouched).toMatchObject({ grade: 1, source: null, difficultyStars: null });
        expect(JSON.parse(untouched!.knowledgePoints ?? '[]')).toEqual(['旧']);
    });

    it('非管理员返回 403 且不改动题目', async () => {
        await database.questionBank.create({
            data: { id: 'bank-batch', name: '批量题库', stage: 'primary', questionCount: 1 },
        });
        await database.bankQuestion.create({
            data: { id: 'q1', bankId: 'bank-batch', stage: 'primary', text: '题1', grade: 1 },
        });
        await database.user.create({
            data: { id: 'user-1', email: 'user@localhost', name: 'User', role: 'user', isActive: true, password: 'x' },
        });
        mocks.getServerSession.mockResolvedValue({
            user: { id: 'user-1', email: 'user@localhost', role: 'user' },
            expires: '2099-01-01',
        });

        const response = await BATCH_PATCH(
            new Request('http://localhost/api/question-banks/bank-batch/questions', {
                method: 'PATCH',
                body: JSON.stringify({ ids: ['q1'], grade: 5 }),
                headers: { 'Content-Type': 'application/json' },
            }),
            { params: Promise.resolve({ id: 'bank-batch' }) }
        );

        expect(response.status).toBe(403);
        const unchanged = await database.bankQuestion.findUnique({ where: { id: 'q1' } });
        expect(unchanged?.grade).toBe(1);
    });
});
