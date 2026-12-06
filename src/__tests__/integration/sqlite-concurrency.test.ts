// @vitest-environment node
/**
 * SQLite 并发调优集成测试（真实 SQLite）：
 * - 验证 ensureSqlitePragmas 生效（journal_mode=wal、busy_timeout）
 * - 验证并发读取错题列表 + 写入错题不出现 SQLITE_BUSY
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
    session: {
        user: { id: "user-wal", email: "wal-test@example.com", role: "user" },
        expires: "2099-01-01",
    },
}));

vi.mock("@/lib/prisma", () => ({ get prisma() { return mocks.prisma; } }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => mocks.session) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/lib/mastery", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/mastery")>()),
    scheduleMasteryEvaluation: vi.fn(),
}));

import { POST as CREATE_ERROR } from "@/app/api/error-items/route";
import { GET as LIST_ERRORS } from "@/app/api/error-items/list/route";
import { ensureSqlitePragmas, resetSqlitePragmasForTest } from "@/lib/sqlite-pragmas";

let database: PrismaClient;
let directory: string;
let dbUrl: string;

beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), "wrong-notebook-sqlite-wal-test-"));
    dbUrl = `file:${join(directory, "test.db")}`;
    execFileSync(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL: dbUrl },
        stdio: "pipe",
    });
    const { PrismaClient } = await import("@prisma/client");
    database = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    resetSqlitePragmasForTest(database);
    await database.user.deleteMany();
    await database.user.create({
        data: { id: "user-wal", email: "wal-test@example.com", password: "test-only" },
    });
    await database.subject.create({
        data: { id: "math-wal", name: "数学", userId: "user-wal" },
    });
});

afterAll(async () => {
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

describe("SQLite WAL 与并发读写集成测试", () => {
    it("ensureSqlitePragmas 正确开启 WAL 模式与 busy_timeout", async () => {
        // Prisma 默认连接池会打开多个 SQLite 连接，而 PRAGMA busy_timeout 仅作用于当前连接；
        // 使用单连接客户端验证 ensureSqlitePragmas 写入与回读命中同一条物理连接，避免并发压测下池调度抖动。
        const { PrismaClient } = await import("@prisma/client");
        const singleUrl = `${dbUrl}?connection_limit=1`;
        const singleClient = new PrismaClient({ datasources: { db: { url: singleUrl } } });
        try {
            const applied = await ensureSqlitePragmas({ client: singleClient, databaseUrl: singleUrl });
            expect(applied).toBe(true);

            const journalRows = await singleClient.$queryRawUnsafe<Array<{ journal_mode: string }>>("PRAGMA journal_mode;");
            expect(journalRows[0]?.journal_mode?.toLowerCase()).toBe("wal");

            const timeoutRows = await singleClient.$queryRawUnsafe<Array<{ timeout: number }>>("PRAGMA busy_timeout;");
            expect(Number(timeoutRows[0]?.timeout)).toBe(30000);
        } finally {
            resetSqlitePragmasForTest(singleClient);
            await singleClient.$disconnect();
        }
    });

    it("并发读取错题列表与写入错题不出现 SQLITE_BUSY", async () => {
        await ensureSqlitePragmas({ client: database, databaseUrl: dbUrl });

        const writeTasks = Array.from({ length: 8 }, (_, index) =>
            CREATE_ERROR(new Request("http://localhost/api/error-items", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    questionText: `并发测试题 #${index + 1}：计算 ${index + 1} + ${index + 2}`,
                    subjectId: "math-wal",
                    knowledgePoints: ["加减法"],
                    originalImageUrl: "",
                }),
            }))
        );

        const readTasks = Array.from({ length: 8 }, () =>
            LIST_ERRORS(new Request("http://localhost/api/error-items/list?subjectId=math-wal"))
        );

        const responses = await Promise.all([...writeTasks, ...readTasks]);
        for (const res of responses) {
            expect(res.status).toBeLessThan(300);
        }

        const total = await database.errorItem.count({ where: { userId: "user-wal" } });
        expect(total).toBe(8);
    });
});
