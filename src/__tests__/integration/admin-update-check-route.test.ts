// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateCheckResult } from "@/lib/update-check-version";

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
    getServerSession: vi.fn(),
    checkForUpdates: vi.fn<() => Promise<UpdateCheckResult>>(),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return mocks.prisma; } }));
vi.mock("@/lib/update-check", () => ({
    checkForUpdates: mocks.checkForUpdates,
}));

import { GET } from "@/app/api/admin/update-check/route";

let database: PrismaClient;
let directory: string;
const admin = { user: { id: "admin-1", email: "admin@localhost", role: "admin" }, expires: "2099-01-01" };
const user = { user: { id: "user-1", email: "user@localhost", role: "user" }, expires: "2099-01-01" };

async function signIn(session: typeof admin | null) {
    mocks.getServerSession.mockResolvedValue(session);
    if (!session) return;
    await database.user.upsert({
        where: { email: session.user.email },
        update: {},
        create: { id: session.user.id, email: session.user.email, password: "x", role: session.user.role },
    });
}

beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), "wrong-notebook-admin-update-check-test-"));
    const url = `file:${join(directory, "test.db")}`;
    execFileSync(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL: url },
        stdio: "pipe",
    });
    database = new PrismaClient({ datasources: { db: { url } } });
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    mocks.checkForUpdates.mockReset();
    mocks.checkForUpdates.mockResolvedValue({
        enabled: true,
        status: "ok",
        currentVersion: "2026.12.18",
        latestVersion: "2026.12.20",
        latestTag: "v2026.12.20",
        hasUpdate: true,
        publishedAt: "2026-12-20T15:05:32Z",
        downloadUrl: "https://www.ponynote.com/download/",
        releaseUrl: "https://github.com/margrop/wrong-notebook/releases/tag/v2026.12.20",
        highlights: ["新功能测试"],
        deploymentType: "docker",
        checkedAt: "2026-12-21T00:00:00.000Z",
        cached: false,
    });
    await signIn(admin);
});

afterAll(async () => {
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

describe("/api/admin/update-check", () => {
    it("未登录返回 401，普通用户返回 403", async () => {
        await signIn(null);
        expect((await GET(new Request("http://localhost/api/admin/update-check"))).status).toBe(401);

        await signIn(user);
        expect((await GET(new Request("http://localhost/api/admin/update-check"))).status).toBe(403);
        expect(mocks.checkForUpdates).not.toHaveBeenCalled();
    });

    it("管理员返回版本检查结果，并透传 force=1", async () => {
        const res = await GET(new Request("http://localhost/api/admin/update-check"));
        expect(res.status).toBe(200);
        expect(mocks.checkForUpdates).toHaveBeenCalledWith({ force: false });
        const body = await res.json();
        expect(body).toMatchObject({
            enabled: true,
            status: "ok",
            hasUpdate: true,
            latestVersion: "2026.12.20",
        });

        await GET(new Request("http://localhost/api/admin/update-check?force=1"));
        expect(mocks.checkForUpdates).toHaveBeenLastCalledWith({ force: true });
    });
});
