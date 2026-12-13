import type { LucideIcon } from "lucide-react";
import { BarChart3, BookOpen, Home, LibraryBig, PlusCircle } from "lucide-react";
import type { translations } from "@/lib/translations";
import { DEFAULT_MOBILE_NAV_FOURTH, isMobileNavFourth, type MobileNavFourth } from "@/lib/mobile-nav";

/** 导航项 key：对应 translations 中 t.nav 的翻译 key */
export type NavKey = keyof typeof translations.en.nav;

export interface NavItem {
    key: NavKey;
    href: string;
    icon: LucideIcon;
    match: (pathname: string) => boolean;
}

/** 登录、注册与打印页不显示导航 */
export const BARE_PATHS: RegExp[] = [/^\/login/, /^\/register/, /^\/setup/, /^\/print-preview/, /^\/exams\/[^/]+\/print/];

/**
 * 全局一级导航（桌面顶部与手机底栏统一为 4 项）：
 * 复习 / 举一反三 / 组卷打印已收敛至具体错题本内部（/notebooks/[id]/*），
 * 旧路径（/review、/practice、/exams）访问时高亮「错题本」。
 */
export const NAV_ITEMS: NavItem[] = [
    { key: "home", href: "/", icon: PlusCircle, match: (p) => p === "/" },
    {
        key: "notebooks",
        href: "/notebooks",
        icon: BookOpen,
        match: (p) =>
            p.startsWith("/notebooks") ||
            p.startsWith("/error-items") ||
            p.startsWith("/review") ||
            p.startsWith("/practice") ||
            p.startsWith("/exams"),
    },
    { key: "stats", href: "/stats", icon: BarChart3, match: (p) => p.startsWith("/stats") || p.startsWith("/tags") },
    { key: "banks", href: "/banks", icon: LibraryBig, match: (p) => p.startsWith("/banks") },
];

/** 关闭本人错题录入与管理时的精简导航（首页 + 真题库），避免仅剩真题库而无法返回首页 */
export const COMPACT_NAV_ITEMS: NavItem[] = [
    { key: "overview", href: "/", icon: Home, match: (p) => p === "/" },
    ...NAV_ITEMS.filter((item) => item.key === "banks"),
];

/** 手机底部标签栏：与桌面端一致，固定为 4 项（保留参数签名兼容旧调用方） */
export function getMobileNavItems(_fourth: MobileNavFourth = DEFAULT_MOBILE_NAV_FOURTH): NavItem[] {
    void _fourth;
    return NAV_ITEMS;
}

/** 默认手机底部标签栏。 */
export const MOBILE_NAV_ITEMS: NavItem[] = getMobileNavItems();

export { DEFAULT_MOBILE_NAV_FOURTH, isMobileNavFourth };
export type { MobileNavFourth };

/** 品牌配置：fork 项目可替换图标路径 */
export const APP_BRAND = { iconSrc: "/icons/icon.png" } as const;

/** 当前路径是否不显示导航 */
export function isBarePath(pathname: string): boolean {
    return BARE_PATHS.some((pattern) => pattern.test(pathname));
}

/** 返回第一个 match 的导航项 key；无匹配返回 null */
export function findActiveNavKey(pathname: string): NavKey | null {
    const item = NAV_ITEMS.find((nav) => nav.match(pathname));
    return item ? item.key : null;
}
