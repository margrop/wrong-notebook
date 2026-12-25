// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    warn: vi.fn(),
    info: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({
    createLogger: () => ({
        debug: vi.fn(),
        info: mocks.info,
        warn: mocks.warn,
        error: vi.fn(),
    }),
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        $queryRawUnsafe: vi.fn(),
    },
}));

import {
    DEFAULT_SQLITE_BUSY_TIMEOUT_MS,
    ensureSqlitePragmas,
    isSqliteDatabaseUrl,
    normalizeSqliteDatabaseUrl,
    resetSqlitePragmasForTest,
    resolveSqliteBusyTimeoutMs,
} from "@/lib/sqlite-pragmas";

describe("sqlite-pragmas", () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        mocks.warn.mockReset();
        mocks.info.mockReset();
        delete process.env.SQLITE_BUSY_TIMEOUT_MS;
        delete process.env.NEXT_PHASE;
        process.env.DATABASE_URL = "file:./test.db";
    });

    afterEach(() => {
        process.env = { ...originalEnv };
    });

    it("为 SQLite 连接默认补齐 connection_limit=1 且不覆盖显式配置", () => {
        expect(normalizeSqliteDatabaseUrl("file:./dev.db")).toBe("file:./dev.db?connection_limit=1");
        expect(normalizeSqliteDatabaseUrl("file:./dev.db?mode=rwc")).toBe("file:./dev.db?mode=rwc&connection_limit=1");
        expect(normalizeSqliteDatabaseUrl("file:./dev.db?connection_limit=4")).toBe("file:./dev.db?connection_limit=4");
        expect(normalizeSqliteDatabaseUrl("file:./dev.db?mode=rwc&CONNECTION_LIMIT=2")).toBe("file:./dev.db?mode=rwc&CONNECTION_LIMIT=2");
        expect(normalizeSqliteDatabaseUrl("postgresql://user:pass@localhost/db")).toBe("postgresql://user:pass@localhost/db");
        expect(normalizeSqliteDatabaseUrl("")).toBe("");
        expect(normalizeSqliteDatabaseUrl(undefined)).toBeUndefined();
    });

    it("正确判断 SQLite 连接字符串", () => {
        expect(isSqliteDatabaseUrl("file:./dev.db")).toBe(true);
        expect(isSqliteDatabaseUrl("FILE:/data/app.db")).toBe(true);
        expect(isSqliteDatabaseUrl("postgresql://user:pass@localhost/db")).toBe(false);
        expect(isSqliteDatabaseUrl("")).toBe(false);
        expect(isSqliteDatabaseUrl(undefined)).toBe(false);
    });

    it("正确解析 SQLITE_BUSY_TIMEOUT_MS 并在非法值时回退默认值", () => {
        expect(resolveSqliteBusyTimeoutMs(undefined, undefined)).toBe(DEFAULT_SQLITE_BUSY_TIMEOUT_MS);
        expect(resolveSqliteBusyTimeoutMs(undefined, "45000")).toBe(45000);
        expect(resolveSqliteBusyTimeoutMs(15000, "45000")).toBe(15000);
        expect(resolveSqliteBusyTimeoutMs(undefined, "0")).toBe(DEFAULT_SQLITE_BUSY_TIMEOUT_MS);
        expect(resolveSqliteBusyTimeoutMs(undefined, "-100")).toBe(DEFAULT_SQLITE_BUSY_TIMEOUT_MS);
        expect(resolveSqliteBusyTimeoutMs(undefined, "30000; DROP TABLE User;")).toBe(DEFAULT_SQLITE_BUSY_TIMEOUT_MS);
    });

    it("首次初始化按顺序执行 WAL、busy_timeout、synchronous、foreign_keys 且幂等", async () => {
        const queryRawUnsafe = vi.fn().mockResolvedValue([]);
        const client = { $queryRawUnsafe: queryRawUnsafe };

        const first = await ensureSqlitePragmas({ client, databaseUrl: "file:./dev.db" });
        const second = await ensureSqlitePragmas({ client, databaseUrl: "file:./dev.db" });

        expect(first).toBe(true);
        expect(second).toBe(false);
        expect(queryRawUnsafe.mock.calls.map(([sql]) => sql)).toEqual([
            "PRAGMA journal_mode = WAL;",
            "PRAGMA busy_timeout = 30000;",
            "PRAGMA synchronous = NORMAL;",
            "PRAGMA foreign_keys = ON;",
        ]);

        resetSqlitePragmasForTest(client);
    });

    it("支持通过环境变量 SQLITE_BUSY_TIMEOUT_MS 覆盖 busy_timeout", async () => {
        process.env.SQLITE_BUSY_TIMEOUT_MS = "60000";
        const queryRawUnsafe = vi.fn().mockResolvedValue([]);
        const client = { $queryRawUnsafe: queryRawUnsafe };

        const applied = await ensureSqlitePragmas({ client, databaseUrl: "file:./dev.db" });

        expect(applied).toBe(true);
        expect(queryRawUnsafe).toHaveBeenCalledWith("PRAGMA busy_timeout = 60000;");
    });

    it("非 file: 连接跳过 SQLite PRAGMA", async () => {
        const queryRawUnsafe = vi.fn().mockResolvedValue([]);
        const client = { $queryRawUnsafe: queryRawUnsafe };

        const applied = await ensureSqlitePragmas({
            client,
            databaseUrl: "postgresql://localhost:5432/wrong_notebook",
        });

        expect(applied).toBe(false);
        expect(queryRawUnsafe).not.toHaveBeenCalled();
    });

    it("构建阶段（phase-production-build）不触发数据库写入", async () => {
        process.env.NEXT_PHASE = "phase-production-build";
        const queryRawUnsafe = vi.fn().mockResolvedValue([]);
        const client = { $queryRawUnsafe: queryRawUnsafe };

        const applied = await ensureSqlitePragmas({ client, databaseUrl: "file:./dev.db" });

        expect(applied).toBe(false);
        expect(queryRawUnsafe).not.toHaveBeenCalled();
    });

    it("PRAGMA 执行失败时记录 logger.warn 且不抛出异常", async () => {
        const queryRawUnsafe = vi.fn().mockRejectedValue(new Error("attempt to write a readonly database"));
        const client = { $queryRawUnsafe: queryRawUnsafe };

        const applied = await ensureSqlitePragmas({ client, databaseUrl: "file:./readonly.db" });

        expect(applied).toBe(false);
        expect(mocks.warn).toHaveBeenCalledTimes(1);
    });
});
