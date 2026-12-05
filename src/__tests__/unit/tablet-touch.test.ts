// @vitest-environment node
/**
 * 平板触控：组卷抽屉可按遮罩关闭并占满动态视口、弹窗关闭热区不小于 36px，
 * GeoGebra 画布随容器尺寸变化重新计算。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const dialog = read("src/components/ui/dialog.tsx");
const drawer = read("src/components/exam/exam-create-drawer.tsx");
const geogebra = read("src/components/geogebra-demo.tsx");

describe("弹窗关闭热区", () => {
    it("关闭按钮至少 36×36px 且图标居中", () => {
        expect(dialog).toContain("flex h-9 w-9 items-center justify-center");
        expect(dialog).toContain("right-2 top-2");
    });
});

describe("组卷抽屉", () => {
    it("允许点击遮罩关闭，按需覆盖全局阻止逻辑", () => {
        expect(dialog).toContain("dismissOnPointerOutside");
        expect(dialog).toContain("if (!dismissOnPointerOutside) e.preventDefault();");
        expect(drawer).toContain("dismissOnPointerOutside");
    });

    it("占满 100dvh 并在底部内容区预留安全区", () => {
        expect(drawer).toContain("h-[100dvh]");
        expect(drawer).toContain("pb-[calc(1rem+env(safe-area-inset-bottom))]");
    });
});

describe("GeoGebra 尺寸自适应", () => {
    it("监听容器与视口尺寸变化，用防抖后的 rAF 重算", () => {
        expect(geogebra).toContain("new ResizeObserver(schedule)");
        expect(geogebra).toContain("window.addEventListener(\"resize\", schedule)");
        expect(geogebra).toContain("requestAnimationFrame");
        expect(geogebra).toContain("clampAppletHeight(preferredHeight, viewportHeight ?? 0)");
    });
});
