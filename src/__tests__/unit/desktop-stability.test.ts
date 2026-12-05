// @vitest-environment node
/**
 * 桌面壳稳定性：回环地址绕过系统代理、渲染进程崩溃/加载失败可重载，
 * 以及 second-instance 早于 app.whenReady 时不创建窗口。
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MAX_LOG_BYTES, clampWindowSize, isIgnorableLoadFailure, rotateServerLog } from "../../../packaging/desktop/runtime-policy.js";

const mainJs = readFileSync(join(process.cwd(), "packaging/desktop/main.js"), "utf8");
const desktopPackage = JSON.parse(readFileSync(join(process.cwd(), "packaging/desktop/package.json"), "utf8")) as {
    build: { fileOptions: { files: string[] } };
};

describe("桌面壳回环地址直连", () => {
    it("app 就绪前配置 proxy-bypass-list 覆盖 127.0.0.1 与 localhost", () => {
        expect(mainJs).toContain("app.commandLine.appendSwitch('proxy-bypass-list', '127.0.0.1;localhost;<local>')");
        expect(mainJs.indexOf("proxy-bypass-list")).toBeLessThan(mainJs.indexOf("app.whenReady()"));
    });
});

describe("桌面壳加载失败判定", () => {
    it("ERR_ABORTED 不触发失败提示，其余错误码触发", () => {
        expect(isIgnorableLoadFailure(-3)).toBe(true);
        expect(isIgnorableLoadFailure(-6)).toBe(false);
        expect(isIgnorableLoadFailure(0)).toBe(false);
    });

    it("仅主帧加载失败进入恢复提示", () => {
        expect(mainJs).toContain("if (!isMainFrame || quitting || isIgnorableLoadFailure(errorCode)) return;");
    });
});

describe("桌面壳渲染进程崩溃恢复", () => {
    it("监听崩溃与加载失败并提供重新加载按钮", () => {
        expect(mainJs).toContain("contents.on('render-process-gone'");
        expect(mainJs).toContain("contents.on('did-fail-load'");
        expect(mainJs).toContain("buttons: [localeText.reloadButton, localeText.quitButton]");
        expect(mainJs).toContain("contents.reload()");
    });

    it("正常退出不弹提示，同时只保留一个对话框", () => {
        expect(mainJs).toContain("details.reason === 'clean-exit'");
        expect(mainJs).toContain("recoveryPromptOpen");
    });
});

describe("桌面壳退出与服务进程生命周期", () => {
    it("before-quit 先阻止退出，等待服务进程结束后再退出", () => {
        expect(mainJs).toContain("app.on('before-quit', (event) =>");
        expect(mainJs).toContain("event.preventDefault();");
        expect(mainJs).toContain("shutdownServer().then(() =>");
        expect(mainJs).toContain("exitConfirmed = true;");
    });

    it("Windows 下清理 launcher 派生的子进程，超时强杀避免永久挂起", () => {
        expect(mainJs).toContain("spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']");
        expect(mainJs).toContain("child.kill('SIGKILL')");
        expect(mainJs).toContain("setTimeout(finish, 1000)");
    });

    it("监听 spawn 错误并让健康检查立即报错", () => {
        expect(mainJs).toContain("server.on('error'");
        expect(mainJs).toContain("if (serverError) throw new Error(localeText.errors.serverStartFailed(serverError.message));");
    });

    it("启动期退出不误弹启动失败，服务就绪后重开窗口进入初始化页", () => {
        expect(mainJs).toContain("if (quitting) return;");
        expect(mainJs).toContain("if (baseUrl) win.loadURL(startUrl());");
    });
});

describe("桌面壳 second-instance 冷启动守卫", () => {
    it("app 未就绪时直接返回，不创建窗口", () => {
        expect(mainJs).toContain("if (!app.isReady()) return;");
        expect(mainJs.indexOf("if (!app.isReady()) return;")).toBeLessThan(mainJs.indexOf("if (!win) createWindow();"));
    });
});


describe("桌面壳日志轮转", () => {
    it("超过阈值改名为 server.log.1，未超过继续追加", () => {
        const directory = mkdtempSync(join(tmpdir(), "wn-desktop-log-"));
        try {
            const logFile = join(directory, "server.log");
            writeFileSync(logFile, "x".repeat(MAX_LOG_BYTES));
            expect(rotateServerLog(logFile)).toBe(true);
            expect(readdirSync(directory)).toEqual(["server.log.1"]);

            const smallLogFile = join(directory, "small.log");
            writeFileSync(smallLogFile, "small");
            expect(rotateServerLog(smallLogFile)).toBe(false);
            expect(readFileSync(smallLogFile, "utf8")).toBe("small");
        } finally {
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it("启动服务前轮转，退出时关闭写入流", () => {
        expect(mainJs.indexOf("rotateServerLog(logFile)")).toBeLessThan(mainJs.indexOf("createWriteStream(logFile"));
        expect(mainJs).toContain("closeServerLog()");
        expect(mainJs).toContain("serverLogClosed = true");
    });
});

describe("桌面壳小屏窗口", () => {
    it("按工作区尺寸钳制，1366×768 不被任务栏遮挡", () => {
        expect(clampWindowSize(1280, 860, { width: 1366, height: 728 })).toEqual({ width: 1280, height: 728 });
        expect(clampWindowSize(1280, 860, { width: 1024, height: 600 })).toEqual({ width: 1024, height: 600 });
    });

    it("创建窗口时读取主显示器工作区并应用钳制结果", () => {
        expect(mainJs).toContain("screen.getPrimaryDisplay().workAreaSize");
        expect(mainJs).toContain("clampWindowSize(1280, 860, workArea)");
        expect(mainJs).toContain("width: initialSize.width");
        expect(mainJs).toContain("height: initialSize.height");
    });
});

describe("桌面壳运行时图标", () => {
    it("icon.png 进入打包文件清单", () => {
        expect(desktopPackage.build.fileOptions.files).toContain("icon.png");
        expect(mainJs).toContain("icon: path.join(__dirname, 'icon.png')");
    });
});
