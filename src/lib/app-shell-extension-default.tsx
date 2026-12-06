"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { UserAccountCapabilities } from "@/lib/ai/account";

/** 下游扩展可注入的额外导航菜单项 */
export interface ExtraNavItem {
    key: string;
    href: string;
    label: string;
    icon: LucideIcon;
    match: (pathname: string) => boolean;
}

export interface AppShellHeaderExtensionProps {
    capabilities: UserAccountCapabilities;
}

/**
 * 默认空实现：开源版不在顶栏注入额外导航或状态徽标。
 * 下游托管版可通过 APP_SHELL_EXTENSION 环境变量指向自定义实现文件（如 src/extensions/local/app-shell.tsx）。
 */
export function getExtraNavItems(_capabilities: UserAccountCapabilities): ExtraNavItem[] {
    void _capabilities;
    return [];
}

/** 默认空实现：顶栏右侧操作区扩展插槽 */
export function AppShellHeaderExtension(_props: AppShellHeaderExtensionProps): ReactNode {
    void _props;
    return null;
}
