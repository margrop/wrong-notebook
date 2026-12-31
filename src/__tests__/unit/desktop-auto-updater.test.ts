// @vitest-environment node
/**
 * 桌面端全自动更新模块单元测试：
 * 覆盖版本比较、GitHub 与 CNB 双源并发测速/版本择优与自动回退、SHA-256 强制校验、
 * 各平台安装形态识别、静默安装脚本生成，以及主进程生命周期接入。
 */
import crypto from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const updater = require("../../../packaging/desktop/auto-updater.js") as {
    UPDATE_SOURCES: {
        github: { id: string; latestUrl: string; downloadBaseUrl: string };
        cnb: { id: string; latestUrl: string; downloadBaseUrl: string };
    };
    isAutoUpdateEnvDisabled: (env?: Record<string, string | undefined>) => boolean;
    parseCalverVersion: (raw: string) => { year: number; month: number; day: number; prerelease: number | null } | null;
    compareCalverVersions: (a: string, b: string) => number | null;
    isNewerVersion: (current: string, latest: string) => boolean;
    parseReleaseTagFromLocation: (location: string) => string | null;
    parseSha256Sums: (content: string) => Map<string, string>;
    resolveMacAppBundlePath: (execPath: string) => string | null;
    resolveUpdateTarget: (opts: {
        platform: string;
        arch: string;
        execPath: string;
        env?: Record<string, string | undefined>;
        version: string;
        accessSync?: (p: string, mode?: number) => void;
    }) => { installType: string; assetName: string; targetPath: string; autoInstallSupported: boolean } | null;
    readAutoUpdateSettings: (dataDir: string) => { enabled: boolean };
    writeAutoUpdateSettings: (dataDir: string, settings: { enabled: boolean }) => void;
    selectBestSource: (probes: Array<{
        source: { id: string; latestUrl: string; downloadBaseUrl: string };
        ok: boolean;
        tag: string | null;
        version: string | null;
        latencyMs: number;
    }>) => {
        tag: string;
        version: string;
        primarySource: { id: string };
        fallbackSources: Array<{ id: string }>;
        latencyMs: number;
    } | null;
    probeLatestRelease: (opts: {
        sources?: Array<{ id: string; latestUrl: string; downloadBaseUrl: string }>;
        timeoutMs?: number;
        graceMs?: number;
        fetchImpl: typeof fetch;
        now?: () => number;
    }) => Promise<{
        tag: string;
        version: string;
        primarySource: { id: string };
        fallbackSources: Array<{ id: string }>;
        latencyMs: number;
    } | null>;
    downloadFileWithSha256: (opts: {
        url: string;
        destPath: string;
        expectedSha256: string;
        fetchImpl: typeof fetch;
    }) => Promise<{ destPath: string; sha256: string; bytes: number }>;
    downloadUpdateAsset: (opts: {
        tag: string;
        assetName: string;
        expectedSha256: string;
        sources: Array<{ id: string; downloadBaseUrl: string }>;
        destDir: string;
        fetchImpl: typeof fetch;
        onLog?: (msg: string) => void;
    }) => Promise<{ destPath: string; source: { id: string }; reused: boolean }>;
    buildInstallScript: (opts: {
        installType: string;
        downloadedPath: string;
        targetPath: string;
        pid: number;
        relaunch?: boolean;
        updatesDir: string;
    }) => { scriptPath: string; content: string; command: string; args: string[] } | null;
    cleanupStaleUpdateDirs: (updatesDir: string, currentVersion: string, keepVersion?: string | null) => void;
    createAutoUpdater: (opts: Record<string, unknown>) => {
        start: () => void;
        stop: () => void;
        getState: () => { enabled: boolean; envDisabled: boolean; checking: boolean; pendingUpdate: Record<string, unknown> | null };
        setEnabled: (next: boolean) => boolean;
        checkAndDownload: (opts?: { manual?: boolean }) => Promise<Record<string, unknown>>;
        applyPendingUpdate: (opts?: { relaunch?: boolean }) => boolean;
        getPendingUpdate: () => Record<string, unknown> | null;
    };
};

const mainJs = readFileSync(join(process.cwd(), "packaging/desktop/main.js"), "utf8");
const tempDirs: string[] = [];

function makeTempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "wn-desktop-updater-"));
    tempDirs.push(dir);
    return dir;
}

function sha256Of(data: string | Buffer): string {
    return crypto.createHash("sha256").update(data).digest("hex");
}

afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("版本号与标签解析", () => {
    it("正确比较日期版本号与预发布版，并跳过开发占位版本 0.0.0", () => {
        expect(updater.isNewerVersion("2026.12.20", "2026.12.26")).toBe(true);
        expect(updater.isNewerVersion("2026.12.26-1", "2026.12.26")).toBe(true);
        expect(updater.isNewerVersion("2026.12.26", "2026.12.26")).toBe(false);
        expect(updater.isNewerVersion("2026.12.26", "2026.12.26-2")).toBe(false);
        expect(updater.isNewerVersion("0.0.0", "2026.12.26")).toBe(false);
    });

    it("从 GitHub 绝对路径与 CNB 相对路径 Location 提取正式版标签，忽略预发布版", () => {
        expect(updater.parseReleaseTagFromLocation("https://github.com/margrop/wrong-notebook/releases/tag/v2026.12.26")).toBe("v2026.12.26");
        expect(updater.parseReleaseTagFromLocation("/margrop/wrong-notebook/-/releases/tag/v2026.12.26")).toBe("v2026.12.26");
        expect(updater.parseReleaseTagFromLocation("https://github.com/margrop/wrong-notebook/releases/tag/v2026.12.26-1")).toBeNull();
        expect(updater.parseReleaseTagFromLocation("https://github.com/margrop/wrong-notebook/releases")).toBeNull();
    });

    it("解析 SHA256SUMS.txt 映射并兼容星号前缀", () => {
        const hashA = "a".repeat(64);
        const hashB = "B".repeat(64);
        const sums = updater.parseSha256Sums([
            `${hashA}  WrongNotebook-Win-Setup-2026.12.26-x64.exe`,
            `${hashB} *./WrongNotebook-Mac-2026.12.26-arm64.zip`,
            "invalid line",
        ].join("\n"));
        expect(sums.get("WrongNotebook-Win-Setup-2026.12.26-x64.exe")).toBe(hashA);
        expect(sums.get("WrongNotebook-Mac-2026.12.26-arm64.zip")).toBe("b".repeat(64));
        expect(sums.size).toBe(2);
    });
});

describe("各平台更新目标解析", () => {
    const allowWrite = () => {};
    const denyWrite = () => {
        throw new Error("EACCES");
    };

    it("识别 Windows NSIS 与 Portable 免安装版", () => {
        const nsis = updater.resolveUpdateTarget({
            platform: "win32",
            arch: "x64",
            execPath: "C:\\Program Files\\WrongNotebook\\WrongNotebook.exe",
            env: {},
            version: "2026.12.26",
        });
        expect(nsis).toEqual({
            installType: "win-nsis",
            assetName: "WrongNotebook-Win-Setup-2026.12.26-x64.exe",
            targetPath: "C:\\Program Files\\WrongNotebook\\WrongNotebook.exe",
            autoInstallSupported: true,
        });

        const portable = updater.resolveUpdateTarget({
            platform: "win32",
            arch: "x64",
            execPath: "C:\\Temp\\WrongNotebook.exe",
            env: { PORTABLE_EXECUTABLE_FILE: "D:\\Tools\\WrongNotebook-Win-Portable-2026.12.20-x64.exe" },
            version: "2026.12.26",
        });
        expect(portable).toEqual({
            installType: "win-portable",
            assetName: "WrongNotebook-Win-Portable-2026.12.26-x64.exe",
            targetPath: "D:\\Tools\\WrongNotebook-Win-Portable-2026.12.20-x64.exe",
            autoInstallSupported: true,
        });
    });

    it("识别 macOS arm64/x64 并在目录只读时降级为手动更新", () => {
        expect(updater.resolveMacAppBundlePath("/Applications/WrongNotebook.app/Contents/MacOS/WrongNotebook")).toBe("/Applications/WrongNotebook.app");

        const writableMac = updater.resolveUpdateTarget({
            platform: "darwin",
            arch: "arm64",
            execPath: "/Applications/WrongNotebook.app/Contents/MacOS/WrongNotebook",
            version: "2026.12.26",
            accessSync: allowWrite,
        });
        expect(writableMac?.installType).toBe("mac-zip");
        expect(writableMac?.assetName).toBe("WrongNotebook-Mac-2026.12.26-arm64.zip");
        expect(writableMac?.autoInstallSupported).toBe(true);

        const readOnlyMac = updater.resolveUpdateTarget({
            platform: "darwin",
            arch: "x64",
            execPath: "/Applications/WrongNotebook.app/Contents/MacOS/WrongNotebook",
            version: "2026.12.26",
            accessSync: denyWrite,
        });
        expect(readOnlyMac?.assetName).toBe("WrongNotebook-Mac-2026.12.26-x64.zip");
        expect(readOnlyMac?.autoInstallSupported).toBe(false);
    });

    it("识别 Linux AppImage（支持自动更新）与 .deb（提示手动/APT 升级）", () => {
        const appImage = updater.resolveUpdateTarget({
            platform: "linux",
            arch: "x64",
            execPath: "/tmp/.mount_abc/wrong-notebook",
            env: { APPIMAGE: "/home/user/WrongNotebook.AppImage" },
            version: "2026.12.26",
            accessSync: allowWrite,
        });
        expect(appImage).toEqual({
            installType: "linux-appimage",
            assetName: "WrongNotebook-Linux-2026.12.26-x86_64.AppImage",
            targetPath: "/home/user/WrongNotebook.AppImage",
            autoInstallSupported: true,
        });

        const deb = updater.resolveUpdateTarget({
            platform: "linux",
            arch: "arm64",
            execPath: "/opt/WrongNotebook/wrong-notebook",
            env: {},
            version: "2026.12.26",
        });
        expect(deb).toEqual({
            installType: "linux-deb",
            assetName: "WrongNotebook-Linux-2026.12.26-arm64.deb",
            targetPath: "/opt/WrongNotebook/wrong-notebook",
            autoInstallSupported: false,
        });
    });
});

describe("GitHub 与 CNB 双源智能择优与回退", () => {
    it("版本相同时按网络延迟自动选择更快的源，并将另一源设为备用", () => {
        const cnbFaster = updater.selectBestSource([
            { source: updater.UPDATE_SOURCES.github, ok: true, tag: "v2026.12.26", version: "2026.12.26", latencyMs: 620 },
            { source: updater.UPDATE_SOURCES.cnb, ok: true, tag: "v2026.12.26", version: "2026.12.26", latencyMs: 85 },
        ]);
        expect(cnbFaster?.primarySource.id).toBe("cnb");
        expect(cnbFaster?.fallbackSources.map((s) => s.id)).toEqual(["github"]);

        const githubFaster = updater.selectBestSource([
            { source: updater.UPDATE_SOURCES.github, ok: true, tag: "v2026.12.26", version: "2026.12.26", latencyMs: 60 },
            { source: updater.UPDATE_SOURCES.cnb, ok: true, tag: "v2026.12.26", version: "2026.12.26", latencyMs: 410 },
        ]);
        expect(githubFaster?.primarySource.id).toBe("github");
        expect(githubFaster?.fallbackSources.map((s) => s.id)).toEqual(["cnb"]);
    });

    it("当刚发版 CNB 尚未同步完时，优先选择版本号更新的官方源", () => {
        const picked = updater.selectBestSource([
            { source: updater.UPDATE_SOURCES.github, ok: true, tag: "v2026.12.28", version: "2026.12.28", latencyMs: 500 },
            { source: updater.UPDATE_SOURCES.cnb, ok: true, tag: "v2026.12.26", version: "2026.12.26", latencyMs: 70 },
        ]);
        expect(picked?.tag).toBe("v2026.12.28");
        expect(picked?.primarySource.id).toBe("github");
        expect(picked?.fallbackSources).toEqual([]);
    });

    it("一方超时/不可达时，先响应的一方触发宽限倒计时后立即返回，不被慢源阻塞", async () => {
        const mockFetch = vi.fn((url: string | URL, init?: RequestInit) => {
            const href = String(url);
            if (href.includes("cnb.cool")) {
                return Promise.resolve(new Response(null, {
                    status: 307,
                    headers: { location: "/margrop/wrong-notebook/-/releases/tag/v2026.12.26" },
                }));
            }
            return new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
            });
        }) as unknown as typeof fetch;

        const started = Date.now();
        const result = await updater.probeLatestRelease({
            timeoutMs: 5000,
            graceMs: 80,
            fetchImpl: mockFetch,
        });
        expect(result?.primarySource.id).toBe("cnb");
        expect(result?.tag).toBe("v2026.12.26");
        expect(Date.now() - started).toBeLessThan(1000);
    });

    it("主源下载失败时自动回退到备用源，校验 SHA-256 不匹配则删除临时文件并拒绝", async () => {
        const dir = makeTempDir();
        const payload = Buffer.from("verified-installer-binary");
        const expectedSha = sha256Of(payload);
        const assetName = "WrongNotebook-Win-Setup-2026.12.26-x64.exe";

        const fallbackFetch = vi.fn((url: string | URL) => {
            const href = String(url);
            if (href.includes("cnb.cool")) {
                return Promise.resolve(new Response("server error", { status: 502 }));
            }
            return Promise.resolve(new Response(payload, { status: 200 }));
        });

        const res = await updater.downloadUpdateAsset({
            tag: "v2026.12.26",
            assetName,
            expectedSha256: expectedSha,
            sources: [updater.UPDATE_SOURCES.cnb, updater.UPDATE_SOURCES.github],
            destDir: dir,
            fetchImpl: fallbackFetch as unknown as typeof fetch,
        });
        expect(res.source.id).toBe("github");
        expect(res.reused).toBe(false);
        expect(readFileSync(res.destPath)).toEqual(payload);

        // 本地已校验文件再次调用时直接复用，不再发网络请求
        fallbackFetch.mockClear();
        const reused = await updater.downloadUpdateAsset({
            tag: "v2026.12.26",
            assetName,
            expectedSha256: expectedSha,
            sources: [updater.UPDATE_SOURCES.cnb, updater.UPDATE_SOURCES.github],
            destDir: dir,
            fetchImpl: fallbackFetch as unknown as typeof fetch,
        });
        expect(reused.reused).toBe(true);
        expect(fallbackFetch).not.toHaveBeenCalled();

        // 哈希不匹配必须拒绝并清理 .part 文件
        const badPath = join(dir, "tampered.exe");
        await expect(updater.downloadFileWithSha256({
            url: "https://github.com/margrop/wrong-notebook/releases/download/v2026.12.26/tampered.exe",
            destPath: badPath,
            expectedSha256: "0".repeat(64),
            fetchImpl: vi.fn(() => Promise.resolve(new Response("corrupted", { status: 200 }))) as unknown as typeof fetch,
        })).rejects.toThrow("SHA-256 mismatch");
        expect(existsSync(badPath)).toBe(false);
        expect(existsSync(`${badPath}.part`)).toBe(false);

        // 非 HTTPS 链接与重定向必须拒绝
        await expect(updater.downloadFileWithSha256({
            url: "http://example.com/file.exe",
            destPath: badPath,
            expectedSha256: expectedSha,
            fetchImpl: fallbackFetch as unknown as typeof fetch,
        })).rejects.toThrow("non-HTTPS");
    });
});

describe("跨平台静默安装脚本生成", () => {
    it("为 Windows NSIS / Portable、macOS .zip 和 Linux AppImage 生成安全转义的安装脚本", () => {
        const dir = makeTempDir();

        const nsis = updater.buildInstallScript({
            installType: "win-nsis",
            downloadedPath: "C:\\Users\\Xiao Ma\\AppData\\WrongNotebook-Win-Setup-2026.12.26-x64.exe",
            targetPath: "C:\\Program Files\\WrongNotebook\\WrongNotebook.exe",
            pid: 4321,
            relaunch: true,
            updatesDir: dir,
        });
        expect(nsis?.command).toBe("powershell.exe");
        expect(nsis?.args).toContain("-ExecutionPolicy");
        expect(nsis?.content.startsWith("\uFEFF")).toBe(true);
        expect(nsis?.content).toContain("Wait-Process -Id 4321");
        expect(nsis?.content).toContain("'/S'");
        expect(nsis?.content).toContain("Start-Process -FilePath 'C:\\Program Files\\WrongNotebook\\WrongNotebook.exe'");

        const portable = updater.buildInstallScript({
            installType: "win-portable",
            downloadedPath: "C:\\Temp\\new.exe",
            targetPath: "D:\\My's App\\WrongNotebook.exe",
            pid: 1001,
            relaunch: false,
            updatesDir: dir,
        });
        expect(portable?.content).toContain("D:\\My''s App\\WrongNotebook.exe");
        expect(portable?.content).not.toContain("Start-Process -FilePath 'D:\\My''s App\\WrongNotebook.exe'");

        const mac = updater.buildInstallScript({
            installType: "mac-zip",
            downloadedPath: "/tmp/WrongNotebook-Mac-2026.12.26-arm64.zip",
            targetPath: "/Applications/WrongNotebook.app",
            pid: 2222,
            relaunch: true,
            updatesDir: dir,
        });
        expect(mac?.command).toBe("/bin/sh");
        expect(mac?.content).toContain("/usr/bin/ditto -xk");
        expect(mac?.content).toContain("xattr -dr com.apple.quarantine");
        expect(mac?.content).toContain("/usr/bin/open -n");

        const appImage = updater.buildInstallScript({
            installType: "linux-appimage",
            downloadedPath: "/tmp/new.AppImage",
            targetPath: "/home/user/Wrong Notebook.AppImage",
            pid: 3333,
            relaunch: true,
            updatesDir: dir,
        });
        expect(appImage?.command).toBe("/bin/sh");
        expect(appImage?.content).toContain("chmod 0755");
        expect(appImage?.content).toContain("'/home/user/Wrong Notebook.AppImage'");
        expect(appImage?.content).toContain("nohup");
    });
});

describe("全自动更新控制器端到端与主进程接入", () => {
    it("自动检测、下载、校验、清理旧缓存，并在退出时派生一次静默安装进程", async () => {
        const dataDir = makeTempDir();
        const updatesDir = join(dataDir, "updates");
        mkdirSync(join(updatesDir, "2026.12.10"), { recursive: true });

        expect(updater.readAutoUpdateSettings(dataDir)).toEqual({ enabled: true });
        updater.writeAutoUpdateSettings(dataDir, { enabled: false });
        expect(updater.readAutoUpdateSettings(dataDir)).toEqual({ enabled: false });
        updater.writeAutoUpdateSettings(dataDir, { enabled: true });

        const binary = Buffer.from("new-version-appimage-binary");
        const binaryHash = sha256Of(binary);
        const assetName = "WrongNotebook-Linux-2026.12.26-x86_64.AppImage";
        const targetAppImage = join(dataDir, "WrongNotebook.AppImage");
        writeFileSync(targetAppImage, "old-binary");

        const mockFetch = vi.fn((url: string | URL) => {
            const href = String(url);
            if (href.endsWith("/releases/latest")) {
                return Promise.resolve(new Response(null, {
                    status: 307,
                    headers: { location: "/margrop/wrong-notebook/-/releases/tag/v2026.12.26" },
                }));
            }
            if (href.endsWith("/SHA256SUMS.txt")) {
                return Promise.resolve(new Response(`${binaryHash}  ${assetName}\n`, { status: 200 }));
            }
            if (href.endsWith(`/${assetName}`)) {
                return Promise.resolve(new Response(binary, { status: 200 }));
            }
            return Promise.resolve(new Response("not found", { status: 404 }));
        }) as unknown as typeof fetch;

        const spawnMock = vi.fn(() => ({ unref: vi.fn() }));
        const onUpdateReady = vi.fn();

        const controller = updater.createAutoUpdater({
            currentVersion: "2026.12.20",
            dataDir,
            isPackaged: true,
            platform: "linux",
            arch: "x64",
            execPath: "/tmp/mount/wrong-notebook",
            env: { APPIMAGE: targetAppImage },
            pid: 9999,
            fetchImpl: mockFetch,
            spawnImpl: spawnMock,
            onUpdateReady,
        });

        const result = await controller.checkAndDownload({ manual: false });
        expect(result.status).toBe("ready");
        expect(onUpdateReady).toHaveBeenCalledTimes(1);
        expect(existsSync(join(updatesDir, "2026.12.10"))).toBe(false);
        expect(controller.getPendingUpdate()?.version).toBe("2026.12.26");

        expect(controller.applyPendingUpdate({ relaunch: false })).toBe(true);
        expect(spawnMock).toHaveBeenCalledTimes(1);
        // 幂等保护：重复调用不重复拉起安装进程
        expect(controller.applyPendingUpdate({ relaunch: false })).toBe(false);
        expect(spawnMock).toHaveBeenCalledTimes(1);
    });

    it("UPDATE_CHECK_DISABLED=true 时跳过后台自动检查", async () => {
        const dataDir = makeTempDir();
        const mockFetch = vi.fn() as unknown as typeof fetch;
        const controller = updater.createAutoUpdater({
            currentVersion: "2026.12.20",
            dataDir,
            isPackaged: true,
            env: { UPDATE_CHECK_DISABLED: "true" },
            fetchImpl: mockFetch,
        });
        const res = await controller.checkAndDownload({ manual: false });
        expect(res.status).toBe("skipped");
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it("main.js 正确接入自动更新模块并在退出前触发静默安装", () => {
        expect(mainJs).toContain("require('./auto-updater')");
        expect(mainJs).toContain("createAutoUpdater(");
        expect(mainJs).toContain("autoUpdater.start()");
        expect(mainJs).toContain("applyPendingUpdateOnQuit()");
    });
});
