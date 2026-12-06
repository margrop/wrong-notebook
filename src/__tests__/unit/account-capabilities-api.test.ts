// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiAccountProvider, UserAccountCapabilities } from "@/lib/ai/account";

const mocks = vi.hoisted(() => ({
    session: {
        user: { id: "user-cap-1", email: "cap@example.com", role: "user" },
        expires: "2099-01-01",
    } as { user: { id: string; email: string; role: string }; expires: string } | null,
    user: {
        id: "user-cap-1",
        email: "cap@example.com",
        role: "user",
        isActive: true,
    } as Record<string, unknown> | null,
    provider: {
        authorize: vi.fn(),
        resolveConfig: vi.fn(),
        record: vi.fn(),
        onUserDeleted: vi.fn(),
        getCapabilities: undefined as ((userId: string) => Promise<UserAccountCapabilities>) | undefined,
    } as AiAccountProvider,
    warnLog: vi.fn(),
}));

vi.mock("next-auth", () => ({
    getServerSession: vi.fn(async () => mocks.session),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({
    prisma: {
        user: {
            findUnique: vi.fn(async () => mocks.user),
        },
    },
}));
vi.mock("@/lib/ai/account-provider", () => ({
    getAiAccountProvider: () => mocks.provider,
}));
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({
        debug: vi.fn(),
        info: vi.fn(),
        warn: mocks.warnLog,
        error: vi.fn(),
    }),
}));

import { GET } from "@/app/api/account/capabilities/route";

describe("GET /api/account/capabilities", () => {
    beforeEach(() => {
        mocks.session = {
            user: { id: "user-cap-1", email: "cap@example.com", role: "user" },
            expires: "2099-01-01",
        };
        mocks.user = {
            id: "user-cap-1",
            email: "cap@example.com",
            role: "user",
            isActive: true,
        };
        mocks.provider.getCapabilities = undefined;
        mocks.warnLog.mockReset();
    });

    it("未登录时返回 401", async () => {
        mocks.session = null;
        const res = await GET(new Request("http://localhost/api/account/capabilities"));
        expect(res.status).toBe(401);
    });

    it("默认未实现 getCapabilities 时返回 200 空对象 {}", async () => {
        const res = await GET(new Request("http://localhost/api/account/capabilities"));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({});
    });

    it("扩展实现 getCapabilities 时返回对应能力与元数据", async () => {
        mocks.provider.getCapabilities = vi.fn(async (userId: string) => ({
            hideAiSettings: true,
            hideSelfDelete: true,
            meta: { plan: "family-pro", memberRole: "child", uid: userId },
        }));

        const res = await GET(new Request("http://localhost/api/account/capabilities"));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            hideAiSettings: true,
            hideSelfDelete: true,
            meta: { plan: "family-pro", memberRole: "child", uid: "user-cap-1" },
        });
    });

    it("扩展 getCapabilities 抛出异常时降级返回 {} 并记录 logger.warn", async () => {
        mocks.provider.getCapabilities = vi.fn(async () => {
            throw new Error("upstream service unavailable");
        });

        const res = await GET(new Request("http://localhost/api/account/capabilities"));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({});
        expect(mocks.warnLog).toHaveBeenCalledTimes(1);
    });
});
