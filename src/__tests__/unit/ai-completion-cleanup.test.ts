// @vitest-environment node
/**
 * AiCompletion 保留期清理（真实 SQLite）：只删过期明细，不影响 AiUsage/AiDailyUsage，
 * 保留天数可由环境变量覆盖；定时清理启动一分钟后执行并转为 6 小时周期。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ prisma: undefined as PrismaClient | undefined }));

vi.mock('@/lib/prisma', () => ({ get prisma() { return mocks.prisma; } }));
vi.mock('@/lib/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import {
    DEFAULT_AI_COMPLETION_RETENTION_DAYS,
    aiCompletionRetentionDays,
    purgeAiCompletions,
    startAiCompletionCleanupScheduler,
} from '@/lib/ai/completion-cleanup';

const DAY = 24 * 60 * 60 * 1000;

let database: PrismaClient;
let directory: string;

beforeAll(async () => {
    // 只使用系统临时数据库，不接触开发或生产数据
    directory = mkdtempSync(join(tmpdir(), 'wrong-notebook-ai-completion-cleanup-test-'));
    const url = `file:${join(directory, 'test.db')}`;
    execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
        env: { ...process.env, DATABASE_URL: url },
        stdio: 'pipe',
    });
    database = new PrismaClient({ datasources: { db: { url } } });
    await database.$queryRaw`PRAGMA journal_mode = WAL`;
    await database.$queryRaw`PRAGMA busy_timeout = 30000`;
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    await database.aiCompletion.deleteMany();
    await database.aiUsage.deleteMany();
    await database.aiDailyUsage.deleteMany();
    await database.user.deleteMany();
    await database.user.createMany({ data: [
        { id: 'user-1', email: 'cleanup@example.com', password: 'test-only' },
        { id: 'user-2', email: 'other@example.com', password: 'test-only' },
    ] });
}, 30000);

afterAll(async () => {
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/** 建一条用量明细；createdAt 由调用方按 now 计算 */
function completion(id: string, createdAt: Date, overrides: Partial<Prisma.AiCompletionUncheckedCreateInput> = {}): Prisma.AiCompletionUncheckedCreateInput {
    return { id, userId: 'user-1', kind: 'analyze', task: 'analyze', provider: 'openai', durationMs: 10, status: 'succeeded', createdAt, ...overrides };
}

describe('AI 用量明细保留期清理', () => {
    it('超过保留期的明细被删除，保留期内与未设置 createdAt 的明细保留', async () => {
        const now = new Date();
        const old = new Date(now.getTime() - 200 * DAY);
        const recent = new Date(now.getTime() - 2 * DAY);
        await database.aiCompletion.createMany({ data: [
            completion('old', old),
            completion('recent', recent),
            completion('other-user-old', old, { userId: 'user-2' }),
        ] });

        expect(await purgeAiCompletions(now, 'user-1')).toBe(1);
        const remaining = await database.aiCompletion.findMany({ select: { id: true }, orderBy: { id: 'asc' } });
        expect(remaining.map((row) => row.id)).toEqual(['other-user-old', 'recent']);
    });

    it('不给 userId 时清理所有用户，不影响 AiUsage 与 AiDailyUsage 汇总', async () => {
        const now = new Date();
        const old = new Date(now.getTime() - 200 * DAY);
        await database.aiCompletion.createMany({ data: [
            completion('u1-old', old),
            completion('u2-old', old, { userId: 'user-2' }),
            completion('u2-recent', new Date(now.getTime() - DAY), { userId: 'user-2' }),
        ] });
        await database.aiUsage.createMany({ data: [
            { id: 'usage-old', userId: 'user-1', kind: 'analyze', createdAt: old },
            { id: 'usage-new', userId: 'user-1', kind: 'practice', createdAt: new Date(now.getTime() - DAY) },
        ] });
        await database.aiDailyUsage.create({ data: { id: 'daily-old', userId: 'user-1', day: old.toISOString(), count: 12 } });

        expect(await purgeAiCompletions(now)).toBe(2);
        expect(await database.aiCompletion.findMany({ select: { id: true } })).toEqual([{ id: 'u2-recent' }]);
        expect(await database.aiUsage.count()).toBe(2);
        expect((await database.aiDailyUsage.findUnique({ where: { id: 'daily-old' } }))?.count).toBe(12);
    });

    it('保留天数由 AI_COMPLETION_RETENTION_DAYS 覆盖，非法值回退默认', () => {
        vi.stubEnv('AI_COMPLETION_RETENTION_DAYS', '');
        expect(aiCompletionRetentionDays()).toBe(DEFAULT_AI_COMPLETION_RETENTION_DAYS);
        vi.stubEnv('AI_COMPLETION_RETENTION_DAYS', 'abc');
        expect(aiCompletionRetentionDays()).toBe(DEFAULT_AI_COMPLETION_RETENTION_DAYS);
        vi.stubEnv('AI_COMPLETION_RETENTION_DAYS', '30');
        expect(aiCompletionRetentionDays()).toBe(30);
        vi.stubEnv('AI_COMPLETION_RETENTION_DAYS', '99999');
        expect(aiCompletionRetentionDays()).toBe(3650);
        vi.unstubAllEnvs();
    });
});

describe('定时清理', () => {
    /** 启动调度器前重置全局标记，避免与其他用例共用状态 */
    function freshScheduler() {
        const globalState = globalThis as { __aiCompletionCleanupStarted?: boolean };
        globalState.__aiCompletionCleanupStarted = false;
    }

    it('启动一分钟后清理一次，之后每 6 小时一次，且重复启动不叠加定时器', async () => {
        vi.useFakeTimers();
        try {
            freshScheduler();
            const old = new Date(Date.now() - 200 * DAY);
            await database.aiCompletion.create({ data: completion('scheduled-old', old) });
            startAiCompletionCleanupScheduler();
            startAiCompletionCleanupScheduler();
            expect(vi.getTimerCount()).toBe(1);
            expect(await database.aiCompletion.count()).toBe(1);
            await vi.advanceTimersByTimeAsync(60 * 1000);
            expect(vi.getTimerCount()).toBe(1);
            await vi.waitFor(async () => { expect(await database.aiCompletion.count()).toBe(0); });
            await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
            expect(vi.getTimerCount()).toBe(1);
        } finally {
            vi.useRealTimers();
        }
    });
});
