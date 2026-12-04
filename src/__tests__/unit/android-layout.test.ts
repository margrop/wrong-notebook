// @vitest-environment node
/**
 * 安卓布局：4KB 启动日志必须可滚动、可复制，且「重试」按钮始终可见；
 * 服务器配置页内容超出视口时顶部可完整滚动，不能被 layout_gravity=center 裁切。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const mainLayout = readFileSync(join(root, "packaging/android/app/src/main/res/layout/activity_main.xml"), "utf8");
const setupLayout = readFileSync(join(root, "packaging/android/app/src/main/res/layout/activity_setup.xml"), "utf8");

describe("安卓报错页布局", () => {
    it("日志区在 ScrollView 中可滚动，并支持长按选择复制", () => {
        expect(mainLayout).toContain('android:id="@+id/error_message"');
        expect(mainLayout).toContain('android:textIsSelectable="true"');
        expect(mainLayout).toContain('android:fontFamily="monospace"');

        const scrollStart = mainLayout.indexOf("<ScrollView");
        const scrollEnd = mainLayout.indexOf("</ScrollView>");
        expect(scrollStart).toBeGreaterThanOrEqual(0);
        expect(scrollEnd).toBeGreaterThan(scrollStart);
        expect(mainLayout.slice(scrollStart, scrollEnd)).toContain('android:id="@+id/error_message"');
    });

    it("标题与重试按钮在滚动区外，长日志不会把按钮顶出屏幕", () => {
        const scrollEnd = mainLayout.indexOf("</ScrollView>");
        const afterScroll = mainLayout.slice(scrollEnd);
        expect(afterScroll).toContain('android:id="@+id/retry"');
        expect(afterScroll).toContain('android:id="@+id/change_server"');
        expect(afterScroll).toContain('android:id="@+id/copy_log"');

        const beforeScroll = mainLayout.slice(0, mainLayout.indexOf("<ScrollView"));
        expect(beforeScroll).toContain('android:id="@+id/error_title"');
    });
});

describe("安卓服务器配置页布局", () => {
    it("ScrollView 内容不再使用 layout_gravity=center，超出视口时可完整滚动", () => {
        expect(setupLayout).toContain('android:fillViewport="true"');
        expect(setupLayout).not.toContain('android:layout_gravity="center"');
        expect(setupLayout).toContain('android:gravity="center_horizontal"');
    });
});
