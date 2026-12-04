// @vitest-environment node
/**
 * 安卓 WebView 生命周期：拍照结果消费后清空临时状态、启动时清理残留照片、
 * Android 13+ 预测性返回回调，以及下载失败提示原生 Toast。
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
const manifest = readFileSync(
    join(root, "packaging/android/app/src/main/AndroidManifest.xml"),
    "utf8",
);
const bridgeScript = readFileSync(
    join(root, "packaging/android/app/src/main/assets/bridge.js"),
    "utf8",
);

function methodBody(signature: string, indent = "    "): string {
    const start = mainActivity.indexOf(signature);
    expect(start, `未找到 ${signature}`).toBeGreaterThanOrEqual(0);
    const end = mainActivity.indexOf(`\n${indent}}`, start);
    expect(end, `${signature} 方法体不完整`).toBeGreaterThan(start);
    return mainActivity.slice(start, end);
}

describe("安卓拍照状态清理", () => {
    it("onActivityResult 消费拍照结果后置空 cameraFile/cameraUri", () => {
        const result = methodBody("protected void onActivityResult(");
        expect(result).toContain("Uri[] uris = parseChooserResult(resultCode, data);");
        expect(result.indexOf("cameraFile = null;")).toBeGreaterThan(result.indexOf("fileCallback = null;"));
        expect(result).toContain("cameraUri = null;");
    });

    it("启动时与每次拍照前都清理 cache/camera 残留", () => {
        const onCreate = methodBody("protected void onCreate(Bundle savedInstanceState)");
        expect(onCreate).toContain("executor.execute(this::cleanCameraCache);");
        const camera = methodBody("private Intent createCameraIntent()");
        expect(camera).toContain("cleanCameraCache();");
        const cleanup = methodBody("private void cleanCameraCache()");
        expect(cleanup).toContain('new File(getCacheDir(), "camera")');
        expect(cleanup).toContain("file.delete();");
    });
});

describe("安卓预测性返回", () => {
    it("API 33+ 注册 OnBackInvokedCallback，旧系统保留 onBackPressed", () => {
        expect(manifest).toContain('android:enableOnBackInvokedCallback="true"');
        const configure = methodBody("private void configureBackNavigation()");
        expect(configure).toContain("Build.VERSION.SDK_INT >= 33");
        expect(configure).toContain("registerOnBackInvokedCallback(");
        expect(configure).toContain("OnBackInvokedDispatcher.PRIORITY_DEFAULT");

        const handle = methodBody("private void handleBack()");
        expect(handle).toContain("webView.canGoBack()");
        expect(handle).toContain("webView.goBack();");
        expect(handle).toContain("super.onBackPressed();");

        const oldPath = methodBody("public void onBackPressed()");
        expect(oldPath).toContain("handleBack();");
    });
});

describe("安卓下载失败提示", () => {
    it("bridge.js 拉取失败时调用原生 notifyDownloadFailed", () => {
        const catchBlock = bridgeScript.slice(bridgeScript.indexOf(".catch(function (error)"));
        expect(catchBlock).toContain("bridge.notifyDownloadFailed();");
    });

    it("原生方法在 UI 线程弹出 Toast，并限定同源页面", () => {
        const start = mainActivity.indexOf("public void notifyDownloadFailed()");
        expect(start).toBeGreaterThanOrEqual(0);
        const body = mainActivity.slice(start, mainActivity.indexOf("\n        }", start));
        expect(body).toContain("runForTrustedPage(");
        expect(body).toContain("R.string.download_failed");
    });
});
