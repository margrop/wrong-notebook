// @vitest-environment node
/**
 * 安卓原生壳：深色模式资源、window.open 外链接管与 NAS 引导文案。
 * Gradle/WebView 实机行为在 Packages 工作流验证；这里锁定资源与回调实现。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const mainActivity = read("packaging/android/app/src/main/java/com/margrop/wrongnotebook/MainActivity.java");
const enStrings = read("packaging/android/app/src/main/res/values/strings.xml");
const zhStrings = read("packaging/android/app/src/main/res/values-zh/strings.xml");

describe("安卓深色模式", () => {
    it("提供 values-night 与 values-night-v35 资源", () => {
        expect(existsSync(join(process.cwd(), "packaging/android/app/src/main/res/values-night/colors.xml"))).toBe(true);
        expect(existsSync(join(process.cwd(), "packaging/android/app/src/main/res/values-night/themes.xml"))).toBe(true);
        expect(existsSync(join(process.cwd(), "packaging/android/app/src/main/res/values-night-v35/themes.xml"))).toBe(true);
    });

    it("夜间背景为深色且系统栏图标用浅色", () => {
        const colors = read("packaging/android/app/src/main/res/values-night/colors.xml");
        expect(colors).toContain('<color name="background">#121212</color>');
        expect(colors).toContain('<color name="text_secondary">#94A3B8</color>');
        for (const file of [
            "packaging/android/app/src/main/res/values-night/themes.xml",
            "packaging/android/app/src/main/res/values-night-v35/themes.xml",
        ]) {
            const theme = read(file);
            expect(theme).toContain("Theme.Material.NoActionBar");
            expect(theme).toContain('<item name="android:windowLightStatusBar">false</item>');
            expect(theme).toContain('<item name="android:windowLightNavigationBar">false</item>');
        }
    });
});

describe("安卓 window.open", () => {
    it("开启多窗口并实现 onCreateWindow 外链接管", () => {
        expect(mainActivity).toContain("settings.setSupportMultipleWindows(true)");
        expect(mainActivity).toContain("settings.setJavaScriptCanOpenWindowsAutomatically(true)");
        expect(mainActivity).toContain("public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg)");
        expect(mainActivity).toContain("WebView.WebViewTransport transport");
        expect(mainActivity).toContain("transport.setWebView(popup)");
        expect(mainActivity).toContain("openExternal(url)");
    });
});

describe("安卓 NAS 引导文案", () => {
    it("中英文 setup_description 均覆盖群晖与威联通", () => {
        expect(enStrings).toContain("Synology or QNAP NAS");
        expect(zhStrings).toContain("群晖或威联通 NAS");
    });
});
