// @vitest-environment node
/**
 * 安卓单机版 LocalServer 与后台恢复：结束旧进程后等待退出、原子升级服务端目录、
 * 启动超时强杀清理进程号，以及后台被系统回收后保留当前业务路由。
 * Java 代码没有本地测试运行时，按实际源码断言关键分支。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const localServer = readFileSync(
    join(root, "packaging/android/app/src/main/java/com/margrop/wrongnotebook/LocalServer.java"),
    "utf8",
);
const mainActivity = readFileSync(
    join(root, "packaging/android/app/src/main/java/com/margrop/wrongnotebook/MainActivity.java"),
    "utf8",
);

/** 取 Java 方法体：从签名到下一个同缩进的右花括号 */
function methodBody(source: string, signature: string, indent = "    "): string {
    const start = source.indexOf(signature);
    expect(start, `未找到 ${signature}`).toBeGreaterThanOrEqual(0);
    const end = source.indexOf(`\n${indent}}`, start);
    expect(end, `${signature} 方法体不完整`).toBeGreaterThan(start);
    return source.slice(start, end);
}

describe("安卓单机版结束旧服务进程", () => {
    it("killProcess 后轮询 /proc 等待退出，再清理进程号文件", () => {
        expect(localServer).toContain("STOP_WAIT_MS = 3000");
        expect(localServer).toContain("STOP_POLL_MS = 100");
        const stopStale = methodBody(localServer, "private static void stopStale(File pidFile)");
        expect(stopStale).toContain("android.os.Process.killProcess(pid);");
        expect(stopStale).toContain("waitForProcessExit(pid);");
        expect(stopStale.indexOf("waitForProcessExit(pid);")).toBeLessThan(stopStale.indexOf("pidFile.delete();"));

        const wait = methodBody(localServer, "private static void waitForProcessExit(int pid)");
        expect(wait).toContain('new File("/proc/" + pid)');
        expect(wait).toContain("System.currentTimeMillis() + STOP_WAIT_MS");
    });

    it("启动超时先 destroy 等待，仍未退出则 destroyForcibly 并删除进程号", () => {
        const ensureRunning = methodBody(localServer, "static synchronized void ensureRunning(");
        expect(ensureRunning).toContain("process.destroy();");
        expect(ensureRunning).toContain("if (!waitForExit(process)) process.destroyForcibly();");
        expect(ensureRunning.indexOf("process.destroyForcibly();")).toBeLessThan(
            ensureRunning.indexOf("pidFile.delete();"),
        );
    });
});

describe("安卓单机版原子升级服务端目录", () => {
    it("先解压到 server.new 并写安装标记，成功后才换目录", () => {
        const install = methodBody(localServer, "private static void installServer(");
        const writeMarker = install.indexOf('Files.write(new File(staging, marker.getName()).toPath()');
        const moveOld = install.indexOf("serverDir.renameTo(backup)");
        const installNew = install.indexOf("staging.renameTo(serverDir)");
        expect(writeMarker).toBeGreaterThanOrEqual(0);
        expect(moveOld).toBeGreaterThan(writeMarker);
        expect(installNew).toBeGreaterThan(moveOld);
        // 解压前不再删除已有 serverDir，失败时旧服务端仍完整
        expect(install).not.toContain("deleteRecursively(serverDir)");
    });

    it("换目录失败时把旧目录换回 serverDir", () => {
        const install = methodBody(localServer, "private static void installServer(");
        expect(install).toContain("boolean hadOld = serverDir.exists();");
        expect(install).toContain("if (hadOld)");
        expect(install).toContain("backup.renameTo(serverDir);");
    });
});

describe("安卓单机版后台恢复保留当前路由", () => {
    it("同源业务页优先 reload，只有首次启动或无业务页时回到 startUrl", () => {
        const helper = methodBody(mainActivity, "private boolean shouldReloadCurrentPage()");
        expect(helper).toContain("errorView.getVisibility() != View.VISIBLE");
        expect(helper).toContain("ServerConfig.isSameOrigin(Uri.parse(current), serverUrl)");

        const startLocalServer = methodBody(mainActivity, "private void startLocalServer(boolean load)");
        expect(startLocalServer).toContain("if (shouldReloadCurrentPage())");
        expect(startLocalServer).toContain("webView.reload();");
        expect(startLocalServer).toContain("webView.loadUrl(LocalServer.startUrl(this));");
    });
});
