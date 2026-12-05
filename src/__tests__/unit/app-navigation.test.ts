import { describe, expect, it } from "vitest";
import { APP_BRAND, BARE_PATHS, DEFAULT_MOBILE_NAV_FOURTH, MOBILE_NAV_ITEMS, NAV_ITEMS, findActiveNavKey, getMobileNavItems, isBarePath } from "@/lib/app-navigation";
import { translations } from "@/lib/translations";

describe("app-navigation", () => {
    it("BARE_PATHS 匹配无导航路径", () => {
        expect(isBarePath("/login")).toBe(true);
        expect(isBarePath("/login?callbackUrl=%2F")).toBe(true);
        expect(isBarePath("/register")).toBe(true);
        expect(isBarePath("/setup")).toBe(true);
        expect(isBarePath("/setup/abc")).toBe(true);
        expect(isBarePath("/print-preview")).toBe(true);
        expect(isBarePath("/exams/abc/print")).toBe(true);
        expect(isBarePath("/exams/123/print")).toBe(true);
    });

    it("BARE_PATHS 不匹配正常页面", () => {
        expect(isBarePath("/")).toBe(false);
        expect(isBarePath("/notebooks")).toBe(false);
        expect(isBarePath("/exams")).toBe(false);
        expect(isBarePath("/exams/abc")).toBe(false);
        expect(isBarePath("/stats")).toBe(false);
    });

    it("BARE_PATHS 前缀匹配，未锚定结尾（保持原行为）", () => {
        expect(isBarePath("/exams/abc/print-other")).toBe(true);
        expect(isBarePath("/print-preview-other")).toBe(true);
    });

    it("findActiveNavKey 高亮规则", () => {
        expect(findActiveNavKey("/")).toBe("home");
        expect(findActiveNavKey("/notebooks")).toBe("notebooks");
        expect(findActiveNavKey("/notebooks/abc")).toBe("notebooks");
        expect(findActiveNavKey("/error-items/x")).toBe("notebooks");
        expect(findActiveNavKey("/practice/y")).toBe("practice");
        expect(findActiveNavKey("/review")).toBe("review");
        expect(findActiveNavKey("/review/today")).toBe("review");
        expect(findActiveNavKey("/stats")).toBe("stats");
        expect(findActiveNavKey("/tags")).toBe("stats");
        expect(findActiveNavKey("/exams")).toBe("exams");
        expect(findActiveNavKey("/exams/1")).toBe("exams");
        expect(findActiveNavKey("/unknown")).toBeNull();
    });

    it("每个导航项 key 都存在于中英 translations 的 nav 中", () => {
        const enNav = translations.en.nav;
        const zhNav = translations.zh.nav;
        for (const item of NAV_ITEMS) {
            expect(enNav[item.key]).toBeDefined();
            expect(zhNav[item.key]).toBeDefined();
        }
    });

    it("导航项 icon 与 href 均存在", () => {
        for (const item of NAV_ITEMS) {
            expect(item.href).toBeTruthy();
            expect(item.icon).toBeTruthy();
        }
    });

    it("手机底部导航默认使用试卷入口", () => {
        expect(DEFAULT_MOBILE_NAV_FOURTH).toBe("exams");
        expect(MOBILE_NAV_ITEMS.map((item) => item.key)).toEqual(["home", "notebooks", "practice", "exams", "stats"]);
        // 底部各项均来自完整导航列表（href、图标一致）
        for (const item of MOBILE_NAV_ITEMS) {
            const source = NAV_ITEMS.find((nav) => nav.key === item.key);
            expect(source).toBeDefined();
            expect(item.href).toBe(source!.href);
            expect(item.icon).toBe(source!.icon);
        }
    });

    it("手机底部第 4 个入口可切换为复习", () => {
        const reviewItems = getMobileNavItems("review");
        expect(reviewItems.map((item) => item.key)).toEqual(["home", "notebooks", "practice", "review", "stats"]);
        expect(reviewItems[3].match("/review")).toBe(true);
        expect(reviewItems[3].match("/exams")).toBe(false);
    });

    it("手机上复习页与试卷页分别高亮对应入口", () => {
        const practice = MOBILE_NAV_ITEMS.find((item) => item.key === "practice")!;
        expect(practice.match("/practice")).toBe(true);
        expect(practice.match("/practice/x")).toBe(true);
        expect(practice.match("/review")).toBe(false);
        const exams = MOBILE_NAV_ITEMS.find((item) => item.key === "exams")!;
        expect(exams.match("/exams")).toBe(true);
        expect(exams.match("/exams/1")).toBe(true);
        // 复习与真题库仍可从练习页快捷入口进入
        expect(practice.match("/review")).toBe(false);
        expect(practice.match("/banks")).toBe(false);
        // 桌面顶部导航仍为 7 项，高亮规则不变
        expect(NAV_ITEMS).toHaveLength(7);
        expect(findActiveNavKey("/review")).toBe("review");
        expect(findActiveNavKey("/exams")).toBe("exams");
    });

    it("桌面顶部导航按学习顺序排列（复习在提升之前）", () => {
        expect(NAV_ITEMS.map((item) => item.key)).toEqual([
            "home",
            "notebooks",
            "review",
            "practice",
            "stats",
            "exams",
            "banks",
        ]);
        expect(translations.zh.nav.practice).toBe("提升");
    });

    it("APP_BRAND 使用 fork 品牌图标", () => {
        expect(APP_BRAND.iconSrc).toBe("/icons/icon-fork.svg");
    });

    it("BARE_PATHS 与 isBarePath 行为一致", () => {
        const paths = ["/", "/login", "/print-preview", "/exams/1/print", "/notebooks", "/stats", "/unknown"];
        for (const p of paths) {
            expect(isBarePath(p)).toBe(BARE_PATHS.some((r) => r.test(p)));
        }
    });
});
