/**
 * AppShell 扩展插槽的虚拟模块声明；构建时由 next.config.ts 的 APP_SHELL_EXTENSION 解析到默认实现或扩展实现。
 */
declare module "@wrong-notebook/app-shell-extension" {
    export type {
        ExtraNavItem,
        AppShellHeaderExtensionProps,
    } from "@/lib/app-shell-extension-default";
    export function getExtraNavItems(
        capabilities: import("@/lib/ai/account").UserAccountCapabilities
    ): import("@/lib/app-shell-extension-default").ExtraNavItem[];
    export function AppShellHeaderExtension(
        props: import("@/lib/app-shell-extension-default").AppShellHeaderExtensionProps
    ): import("react").ReactNode;
}
