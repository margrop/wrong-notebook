// @vitest-environment node
/**
 * 错题本创建后钩子集成测试（真实 SQLite）：
 * - 未注册钩子时 GET/POST /api/notebooks 行为不变
 * - 手动创建（POST）与自动初始化默认错题本（GET）均正确触发并携带完整字段
 * - 钩子抛错不影响主流程返回 201，记录错误日志且后续钩子继续执行
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
    errorLog: vi.fn(),
    session: {
        user: { id: "user-nb-hook", email: "nb-hook@example.com", role: "user" },
        expires: "2099-01-01",
    },
}));

vi.mock("@/lib/prisma", () => ({ get prisma() { return mocks.prisma; } }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => mocks.session) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: mocks.errorLog,
    }),
}));

import { GET as LIST_NOTEBOOKS, POST as CREATE_NOTEBOOK } from "@/app/api/notebooks/route";
import {
    clearNotebookCreateHooksForTest,
    registerNotebookCreateHook,
} from "@/lib/notebook-hooks";
import type { NotebookCreateEvent } from "@/lib/notebook-hooks";

let database: PrismaClient;
let directory: string;

beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), "wrong-notebook-nb-hook-test-"));
    const url = `file:${join(directory, "test.db")}`;
    execFileSync(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL: url },
        stdio: "pipe",
    });
    const { PrismaClient } = await import("@prisma/client");
    database = new PrismaClient({ datasources: { db: { url } } });
    await database.$queryRaw`PRAGMA journal_mode = WAL`;
    await database.$queryRaw`PRAGMA busy_timeout = 30000`;
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    clearNotebookCreateHooksForTest();
    mocks.errorLog.mockReset();
    await database.user.deleteMany();
    await database.user.create({
        data: {
            id: "user-nb-hook",
            email: "nb-hook@example.com",
            password: "test-only",
            educationStage: "junior_high",
        },
    });
});

afterAll(async () => {
    clearNotebookCreateHooksForTest();
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

describe("错题本创建后钩子（NotebookCreateHook）", () => {
    it("未注册钩子时 GET/POST /api/notebooks 行为正常", async () => {
        const listRes = await LIST_NOTEBOOKS(new Request("http://localhost/api/notebooks"));
        expect(listRes.status).toBe(200);
        const listData = await listRes.json();
        expect(listData.length).toBe(2);

        const createRes = await CREATE_NOTEBOOK(new Request("http://localhost/api/notebooks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "物理", stage: "junior_high", subjectKey: "physics" }),
        }));
        expect(createRes.status).toBe(201);
        const created = await createRes.json();
        expect(created.name).toBe("物理");
        expect(created.role).toBe("owner");
    });

    it("首次 GET 自动初始化默认错题本与 POST 手动创建均触发钩子并携带完整字段", async () => {
        const events: NotebookCreateEvent[] = [];
        registerNotebookCreateHook(async (event) => {
            events.push(event);
        });

        // 首次 GET 自动创建默认数学、英语错题本
        const listRes = await LIST_NOTEBOOKS(new Request("http://localhost/api/notebooks"));
        expect(listRes.status).toBe(200);
        expect(events).toHaveLength(2);
        expect(events.every((e) => e.userId === "user-nb-hook" && e.origin === "auto-default")).toBe(true);
        expect(events.map((e) => e.subjectKey).sort()).toEqual(["english", "math"]);
        expect(events.every((e) => e.subjectId.length > 0 && e.stage === "junior_high")).toBe(true);

        // 再次 GET 不重复创建也不重复触发
        const listAgainRes = await LIST_NOTEBOOKS(new Request("http://localhost/api/notebooks"));
        expect(listAgainRes.status).toBe(200);
        expect(events).toHaveLength(2);

        // 手动 POST 创建错题本
        const createRes = await CREATE_NOTEBOOK(new Request("http://localhost/api/notebooks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "化学", stage: "junior_high", subjectKey: "chemistry" }),
        }));
        expect(createRes.status).toBe(201);
        const created = await createRes.json();

        expect(events).toHaveLength(3);
        expect(events[2]).toEqual({
            userId: "user-nb-hook",
            subjectId: created.id,
            name: "化学",
            stage: "junior_high",
            subjectKey: "chemistry",
            origin: "manual",
        });
    });

    it("钩子抛错时不阻断 POST /api/notebooks 主流程，记录错误日志并继续执行后续钩子", async () => {
        const order: string[] = [];
        registerNotebookCreateHook(async () => {
            order.push("first-fail");
            throw new Error("simulated hook failure");
        });
        registerNotebookCreateHook(async (event) => {
            order.push(`second-ok:${event.name}`);
        });

        const createRes = await CREATE_NOTEBOOK(new Request("http://localhost/api/notebooks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "地理", stage: "junior_high", subjectKey: "geography" }),
        }));

        expect(createRes.status).toBe(201);
        expect(order).toEqual(["first-fail", "second-ok:地理"]);
        expect(mocks.errorLog).toHaveBeenCalledTimes(1);
    });
});
