// @vitest-environment node
/**
 * 安卓 WebView 加固：JS Bridge 保存接口按当前页面同源校验、限制累计写入，
 * 外链只放行 http/https/mailto，单机版网络安全配置仅允许 127.0.0.1 明文。
 * Java 代码没有本地测试运行时，按实际源码断言关键分支。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const mainActivity = readFileSync(
    join(root, "packaging/android/app/src/main/java/com/margrop/wrongnotebook/MainActivity.java"),
    "utf8",
);
const clientNetworkConfig = readFileSync(
    join(root, "packaging/android/app/src/main/res/xml/network_security_config.xml"),
    "utf8",
);
const standaloneNetworkConfig = readFileSync(
    join(root, "packaging/android/app/src/standalone/res/xml/network_security_config.xml"),
    "utf8",
);

/** 取 Java 方法体：从签名到下一个同缩进的右花括号 */
function methodBody(name: string): string {
    const start = mainActivity.indexOf(`public void ${name}(`);
    expect(start, `未找到 ${name}`).toBeGreaterThanOrEqual(0);
    const end = mainActivity.indexOf("\n        }", start);
    expect(end, `${name} 方法体不完整`).toBeGreaterThan(start);
    return mainActivity.slice(start, end);
}

describe("安卓 Bridge 保存接口同源校验", () => {
    it("begin/append/end/abort 均拒绝非同源页面", () => {
        for (const name of ["beginSaveFile", "appendSaveFileChunk", "endSaveFile", "abortSaveFile"]) {
            expect(methodBody(name)).toContain("if (!trustedPage) return;");
        }
    });

    it("getServerUrl 仅向同源页面返回地址", () => {
        const start = mainActivity.indexOf("public String getServerUrl()");
        expect(start).toBeGreaterThanOrEqual(0);
        const body = mainActivity.slice(start, mainActivity.indexOf("\n        }", start));
        expect(body).toContain('return trustedPage ? serverUrl : "";');
    });

    it("同源状态由 UI 线程在页面导航时更新", () => {
        expect(mainActivity).toContain("trustedPage = false;");
        expect(mainActivity).toContain("trustedPage = url != null && ServerConfig.isSameOrigin(Uri.parse(url), serverUrl);");
    });
});

describe("安卓保存临时文件上限", () => {
    it("累计写入超过上限后关闭流并删除半成品", () => {
        expect(mainActivity).toContain("MAX_SAVE_BYTES = 256L * 1024 * 1024");
        expect(mainActivity).toContain("pendingSaveBytes + data.length > MAX_SAVE_BYTES");
        const start = mainActivity.indexOf("private synchronized void failSaveTransfer()");
        expect(start).toBeGreaterThanOrEqual(0);
        const body = mainActivity.slice(start, mainActivity.indexOf("\n    }", start));
        expect(body).toContain("closePendingSaveStream();");
        expect(body).toContain("file.delete();");
    });

    it("解码异常同样中止本次保存", () => {
        const start = mainActivity.indexOf("private synchronized void appendSaveChunk(");
        expect(start).toBeGreaterThanOrEqual(0);
        const body = mainActivity.slice(start, mainActivity.indexOf("\n    }", start));
        expect(body).toContain("failSaveTransfer();");
    });
});

describe("安卓外链协议白名单", () => {
    it("仅放行 http/https/mailto（忽略大小写）", () => {
        const start = mainActivity.indexOf("private static boolean isSafeExternalScheme(");
        expect(start).toBeGreaterThanOrEqual(0);
        const body = mainActivity.slice(start, mainActivity.indexOf("\n    }", start));
        expect(body).toContain('scheme.equalsIgnoreCase("http")');
        expect(body).toContain('scheme.equalsIgnoreCase("https")');
        expect(body).toContain('scheme.equalsIgnoreCase("mailto")');
    });

    it("openExternal 先校验协议再交给系统", () => {
        const start = mainActivity.indexOf("private void openExternal(Uri uri)");
        expect(start).toBeGreaterThanOrEqual(0);
        const body = mainActivity.slice(start, mainActivity.indexOf("\n    }", start));
        expect(body).toContain("if (!isSafeExternalScheme(uri)) return;");
    });
});

describe("安卓 WebView 内容协议禁用", () => {
    it("主 WebView 与弹窗 WebView 均显式禁用 content:// 与 file:// 访问", () => {
        const configureStart = mainActivity.indexOf("private void configureWebView()");
        expect(configureStart).toBeGreaterThanOrEqual(0);
        const configureBody = mainActivity.slice(configureStart, mainActivity.indexOf("\n    }", configureStart));
        expect(configureBody).toContain("settings.setAllowFileAccess(false);");
        expect(configureBody).toContain("settings.setAllowContentAccess(false);");

        const popupStart = mainActivity.indexOf("public boolean onCreateWindow(");
        expect(popupStart).toBeGreaterThanOrEqual(0);
        const popupBody = mainActivity.slice(popupStart, mainActivity.indexOf("\n        }", popupStart));
        expect(popupBody).toContain("popupSettings.setAllowFileAccess(false);");
        expect(popupBody).toContain("popupSettings.setAllowContentAccess(false);");
    });
});

describe("安卓网络安全配置按版本拆分", () => {
    it("客户端版保留局域网明文与用户证书", () => {
        expect(clientNetworkConfig).toContain('cleartextTrafficPermitted="true"');
        expect(clientNetworkConfig).toContain('<certificates src="user" />');
    });

    it("单机版默认禁止明文，仅 127.0.0.1 放行", () => {
        expect(standaloneNetworkConfig).toMatch(/<base-config cleartextTrafficPermitted="false">/);
        expect(standaloneNetworkConfig).toMatch(
            /<domain-config cleartextTrafficPermitted="true">\s*<domain includeSubdomains="false">127\.0\.0\.1<\/domain>/,
        );
        expect(standaloneNetworkConfig).not.toContain('<certificates src="user" />');
    });
});
