import type { LucideIcon } from "lucide-react";
import { BarChart3, BookOpen, CalendarCheck, FileText, LibraryBig, PlusCircle, Sparkles } from "lucide-react";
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

/** 底部导航与顶部导航共用的导航项列表 */
export const NAV_ITEMS: NavItem[] = [
    { key: "home", href: "/", icon: PlusCircle, match: (p) => p === "/" },
    {
        key: "notebooks",
        href: "/notebooks",
        icon: BookOpen,
        match: (p) => p.startsWith("/notebooks") || p.startsWith("/error-items"),
    },
    { key: "review", href: "/review", icon: CalendarCheck, match: (p) => p.startsWith("/review") },
    { key: "practice", href: "/practice", icon: Sparkles, match: (p) => p.startsWith("/practice") },
    { key: "stats", href: "/stats", icon: BarChart3, match: (p) => p.startsWith("/stats") || p.startsWith("/tags") },
    { key: "exams", href: "/exams", icon: FileText, match: (p) => p.startsWith("/exams") },
    { key: "banks", href: "/banks", icon: LibraryBig, match: (p) => p.startsWith("/banks") },
];

function requireNavItem(key: NavKey): NavItem {
    const item = NAV_ITEMS.find((nav) => nav.key === key);
    if (!item) throw new Error(`Missing nav item: ${key}`);
    return item;
}

/** 按个人偏好生成手机底部标签栏；第 4 个入口默认为试卷。 */
export function getMobileNavItems(fourth: MobileNavFourth = DEFAULT_MOBILE_NAV_FOURTH): NavItem[] {
    const fourthItem = requireNavItem(fourth === "review" ? "review" : "exams");
    return [
        requireNavItem("home"),
        requireNavItem("notebooks"),
        requireNavItem("practice"),
        fourthItem,
        requireNavItem("stats"),
    ];
}

/** 默认手机底部标签栏。 */
export const MOBILE_NAV_ITEMS: NavItem[] = getMobileNavItems();

export { DEFAULT_MOBILE_NAV_FOURTH, isMobileNavFourth };
export type { MobileNavFourth };

/** 品牌配置：fork 使用自有图标，路径见 public/icons/icon-fork.svg */
export const APP_BRAND = { iconSrc: "/icons/icon-fork.svg" } as const;

/** 当前路径是否不显示导航 */
export function isBarePath(pathname: string): boolean {
    return BARE_PATHS.some((pattern) => pattern.test(pathname));
}

/** 返回第一个 match 的导航项 key；无匹配返回 null */
export function findActiveNavKey(pathname: string): NavKey | null {
    const item = NAV_ITEMS.find((nav) => nav.match(pathname));
    return item ? item.key : null;
}
