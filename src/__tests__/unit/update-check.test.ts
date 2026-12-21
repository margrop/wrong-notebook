// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compareCalverVersions, isNewerVersion, parseCalverVersion } from "@/lib/update-check-version";

const mocks = vi.hoisted(() => ({
    appVersion: "2026.12.18",
}));

vi.mock("@/lib/app-version", () => ({
    getAppVersion: () => mocks.appVersion,
}));

vi.mock("@/lib/outbound-url", () => ({
    assertSafeExternalUrl: vi.fn(async (value: string) => new URL(value)),
}));

import { checkForUpdates, DEFAULT_DOWNLOAD_URL, resetUpdateCheckCache } from "@/lib/update-check";

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    });
}

describe("update-check-version", () => {
    it("正确解析 YYYY.M.D 与 YYYY.M.D-N 日期版本号", () => {
        expect(parseCalverVersion("2026.12.20")).toEqual({ year: 2026, month: 12, day: 20, prerelease: null });
        expect(parseCalverVersion("v2026.12.20-2")).toEqual({ year: 2026, month: 12, day: 20, prerelease: 2 });
        expect(parseCalverVersion("dev")).toBeNull();
        expect(parseCalverVersion("0.1.0")).toBeNull();
        expect(parseCalverVersion("2026.13.1")).toBeNull();
    });

    it("同日期下正式版高于预览版，跨日期按数值比较", () => {
        expect(compareCalverVersions("2026.12.20", "2026.12.20-2")).toBeGreaterThan(0);
        expect(compareCalverVersions("2026.12.20-2", "2026.12.20-1")).toBeGreaterThan(0);
        expect(compareCalverVersions("2026.12.20", "2026.12.5")).toBeGreaterThan(0);
        expect(compareCalverVersions("2027.1.1", "2026.12.31")).toBeGreaterThan(0);
        expect(compareCalverVersions("2026.12.20", "v2026.12.20")).toBe(0);
        expect(compareCalverVersions("2026.12.20", "dev")).toBeNull();

        expect(isNewerVersion("2026.12.18", "2026.12.20")).toBe(true);
        expect(isNewerVersion("2026.12.20-2", "2026.12.20")).toBe(true);
        expect(isNewerVersion("2026.12.20", "2026.12.20")).toBe(false);
        expect(isNewerVersion("2026.12.21", "2026.12.20")).toBe(false);
        expect(isNewerVersion("dev", "2026.12.20")).toBe(false);
    });
});

describe("checkForUpdates", () => {
    const fetchMock = vi.fn<typeof fetch>();

    beforeEach(() => {
        vi.unstubAllEnvs();
        vi.stubGlobal("fetch", fetchMock);
        fetchMock.mockReset();
        resetUpdateCheckCache();
        mocks.appVersion = "2026.12.18";
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    });

    it("UPDATE_CHECK_DISABLED=true 时直接禁用且不发起外联请求", async () => {
        vi.stubEnv("UPDATE_CHECK_DISABLED", "true");
        const result = await checkForUpdates();
        expect(result.enabled).toBe(false);
        expect(result.status).toBe("disabled");
        expect(result.hasUpdate).toBe(false);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("拉取成功时返回新版本信息，并在 6 小时缓存期内复用缓存", async () => {
        fetchMock.mockResolvedValueOnce(jsonResponse({
            version: "2026.12.20",
            tag: "v2026.12.20",
            publishedAt: "2026-12-20T15:05:32Z",
            downloadUrl: "https://www.ponynote.com/download/",
            releaseUrl: "https://github.com/margrop/wrong-notebook/releases/tag/v2026.12.20",
            highlights: ["支持批量修改掌握状态"],
        }));

        const t0 = 1_700_000_000_000;
        const first = await checkForUpdates({ now: t0 });
        expect(first).toMatchObject({
            enabled: true,
            status: "ok",
            currentVersion: "2026.12.18",
            latestVersion: "2026.12.20",
            latestTag: "v2026.12.20",
            hasUpdate: true,
            highlights: ["支持批量修改掌握状态"],
            cached: false,
        });

        const second = await checkForUpdates({ now: t0 + 10_000 });
        expect(second.cached).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        // 60 秒冷却期内 force=true 仍走缓存
        const forcedEarly = await checkForUpdates({ force: true, now: t0 + 30_000 });
        expect(forcedEarly.cached).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        // 超过 60 秒冷却后 force=true 重新拉取
        fetchMock.mockResolvedValueOnce(jsonResponse({ version: "2026.12.21", tag: "v2026.12.21" }));
        const forcedLater = await checkForUpdates({ force: true, now: t0 + 61_000 });
        expect(forcedLater.cached).toBe(false);
        expect(forcedLater.latestVersion).toBe("2026.12.21");
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("主地址失败时自动回退备用地址，并过滤非 https 链接", async () => {
        fetchMock
            .mockRejectedValueOnce(new Error("timeout"))
            .mockResolvedValueOnce(jsonResponse({
                version: "2026.12.20",
                downloadUrl: "javascript:alert(1)",
                releaseUrl: "http://insecure.example.com",
            }));

        const result = await checkForUpdates();
        expect(result.status).toBe("ok");
        expect(result.hasUpdate).toBe(true);
        expect(result.downloadUrl).toBe(DEFAULT_DOWNLOAD_URL);
        expect(result.releaseUrl).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("全部地址不可用时静默降级为 error 且不抛异常", async () => {
        fetchMock.mockRejectedValue(new Error("network down"));
        const result = await checkForUpdates();
        expect(result.enabled).toBe(true);
        expect(result.status).toBe("error");
        expect(result.hasUpdate).toBe(false);
    });
});
