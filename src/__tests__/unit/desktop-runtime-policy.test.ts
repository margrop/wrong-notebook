// @vitest-environment node
/**
 * 桌面壳运行时隔离：宿主机环境变量清理、渲染进程权限白名单，
 * 以及主窗口/站内子窗口共用导航处理、启动子进程前剔除冲突变量。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanServerEnv, isAllowedPermission, SERVER_ENV_DENYLIST } from "../../../packaging/desktop/runtime-policy.js";

const mainJs = readFileSync(join(process.cwd(), "packaging/desktop/main.js"), "utf8");

describe("桌面壳内置服务端环境隔离", () => {
    it("剔除宿主机可能冲突的变量，保留其余变量", () => {
        const env = {
            PATH: "/usr/bin",
            HOME: "/home/user",
            NODE_OPTIONS: "--require /tmp/hook.js",
            NEXTAUTH_SECRET: "host-secret",
            NEXTAUTH_SECRET_FILE: "/tmp/secret",
            DATABASE_URL: "file:/tmp/host.db",
            CONFIG_DIR: "/tmp/config",
            WRONG_NOTEBOOK_HOME: "/tmp/home",
            PORT: "3000",
            HOSTNAME: "0.0.0.0",
            LANG: "zh_CN.UTF-8",
        };
        const cleaned = cleanServerEnv(env);
        expect(cleaned).toEqual({ PATH: "/usr/bin", HOME: "/home/user", LANG: "zh_CN.UTF-8" });
        expect(env.NODE_OPTIONS).toBe("--require /tmp/hook.js");
        expect(SERVER_ENV_DENYLIST).toContain("NEXTAUTH_SECRET");
    });

    it("启动子进程时使用清理后的环境", () => {
        expect(mainJs).toContain("...cleanServerEnv(process.env)");
    });
});

describe("桌面壳渲染进程权限", () => {
    it("同源页面的剪贴板与音视频权限放行", () => {
        const baseUrl = "http://127.0.0.1:39300";
        expect(isAllowedPermission("http://127.0.0.1:39300/notebooks/1", baseUrl, "clipboard-read")).toBe(true);
        expect(isAllowedPermission("http://127.0.0.1:39300/a", baseUrl, "clipboard-sanitized-write")).toBe(true);
        expect(isAllowedPermission("http://127.0.0.1:39300/a", baseUrl, "media")).toBe(true);
    });

    it("非同源或白名单外的权限拒绝", () => {
        const baseUrl = "http://127.0.0.1:39300";
        expect(isAllowedPermission("http://127.0.0.1:39300.evil.com/a", baseUrl, "clipboard-read")).toBe(false);
        expect(isAllowedPermission("https://example.com/a", baseUrl, "media")).toBe(false);
        expect(isAllowedPermission("http://127.0.0.1:39300/a", baseUrl, "geolocation")).toBe(false);
        expect(isAllowedPermission("http://127.0.0.1:39300/a", baseUrl, "notifications")).toBe(false);
    });

    it("权限请求按同源与白名单审批", () => {
        expect(mainJs).toContain("setPermissionRequestHandler");
        expect(mainJs).toContain("isAllowedPermission(url, baseUrl, permission)");
    });
});

describe("桌面壳站内新窗口", () => {
    it("主窗口与子窗口共用导航处理并显式指定隔离选项", () => {
        expect(mainJs).toContain("attachNavigationHandlers(win.webContents)");
        expect(mainJs).toContain("contents.on('did-create-window'");
        expect(mainJs).toContain("overrideBrowserWindowOptions");
        expect(mainJs).toContain("contextIsolation: true, sandbox: true");
    });
});
