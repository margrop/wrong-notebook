// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminUpdateBanner } from "@/components/admin/admin-update-banner";
import { translations } from "@/lib/translations";
import type { UpdateCheckResult } from "@/lib/update-check-version";

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
}));

vi.mock("@/lib/api-client", () => ({
    apiClient: { get: mocks.get },
}));

vi.mock("@/contexts/LanguageContext", () => ({
    useLanguage: () => ({ t: translations.zh, language: "zh" as const }),
}));

const sampleUpdate: UpdateCheckResult = {
    enabled: true,
    status: "ok",
    currentVersion: "2026.12.18",
    latestVersion: "2026.12.20",
    latestTag: "v2026.12.20",
    hasUpdate: true,
    publishedAt: "2026-12-20T15:05:32Z",
    downloadUrl: "https://www.ponynote.com/download/",
    releaseUrl: "https://github.com/margrop/wrong-notebook/releases/tag/v2026.12.20",
    highlights: ["支持批量修改掌握状态"],
    deploymentType: "docker",
    checkedAt: "2026-12-21T00:00:00.000Z",
    cached: false,
};

let container: HTMLDivElement;
let root: Root;

async function flush() {
    await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
    });
}

function mount() {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<AdminUpdateBanner />));
}

beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(async () => {
    await act(async () => root?.unmount());
    container?.remove();
    window.localStorage.clear();
    vi.unstubAllGlobals();
});

describe("AdminUpdateBanner", () => {
    it("存在新版本时展示提醒条，可打开详情弹窗并按版本号忽略", async () => {
        mocks.get.mockResolvedValueOnce(sampleUpdate);
        mount();
        await flush();

        expect(container.textContent).toContain("发现新版本 v2026.12.20");

        const buttons = Array.from(container.querySelectorAll("button"));
        const viewBtn = buttons.find((b) => b.textContent?.includes("查看更新"));
        expect(viewBtn).toBeDefined();
        act(() => viewBtn!.click());
        await flush();

        expect(document.body.textContent).toContain("支持批量修改掌握状态");
        expect(document.body.textContent).toContain("docker compose pull && docker compose up -d");

        const dismissBtn = buttons.find((b) => b.textContent?.includes("忽略此版本"));
        expect(dismissBtn).toBeDefined();
        act(() => dismissBtn!.click());
        await flush();

        expect(container.textContent).not.toContain("发现新版本 v2026.12.20");
        expect(window.localStorage.getItem("wn-dismissed-update-version")).toBe("2026.12.20");
    });

    it("已是最新版或已禁用时不渲染横幅", async () => {
        mocks.get.mockResolvedValueOnce({ ...sampleUpdate, hasUpdate: false });
        mount();
        await flush();
        expect(mocks.get).toHaveBeenCalledTimes(1);
        expect(container.firstChild).toBeNull();
    });

    it("已忽略当前版本时不再展示横幅", async () => {
        window.localStorage.setItem("wn-dismissed-update-version", "2026.12.20");
        mocks.get.mockResolvedValueOnce(sampleUpdate);
        mount();
        await flush();
        expect(container.firstChild).toBeNull();
    });
});
