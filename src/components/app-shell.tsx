"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { Share2, Shield } from "lucide-react";
import { AdminAccountSwitcher } from "@/components/admin/admin-account-switcher";
import { AdminViewAsBanner } from "@/components/admin/admin-view-as-banner";
import { EulaUpgradeDialog } from "@/components/eula/eula-upgrade-dialog";
import { ImportTasksIndicator } from "@/components/import-tasks/import-tasks-indicator";
import { SettingsDialog } from "@/components/settings-dialog";
import { ShareFallbackDialog } from "@/components/share-fallback-dialog";
import { TelemetryNoticeBanner } from "@/components/telemetry-notice-banner";
import { ThemeToggle } from "@/components/theme-toggle";
import { WeChatShareGuide } from "@/components/wechat-share-guide";
import { Button } from "@/components/ui/button";
import { useAdminViewAs } from "@/contexts/AdminViewAsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useMobileHeaderSlot } from "@/contexts/MobileHeaderContext";
import { useNavigationPreferences } from "@/contexts/NavigationPreferencesContext";
import { watchViewAsChanges } from "@/lib/admin-view-as";
import { APP_BRAND, COMPACT_NAV_ITEMS, getMobileNavItems, NAV_ITEMS, isBarePath } from "@/lib/app-navigation";
import { useEulaGate } from "@/lib/hooks/use-eula-gate";
import { useAccountCapabilities } from "@/lib/hooks/use-account-capabilities";
import { usePageTelemetry } from "@/lib/hooks/use-page-telemetry";
import { useSetupRedirect } from "@/lib/hooks/use-setup-redirect";
import { AppShellHeaderExtension, getExtraNavItems } from "@wrong-notebook/app-shell-extension";
import { shareCurrentPage } from "@/lib/share-page";
import type { ManualCopySharePayload, WeChatShareGuidePayload } from "@/lib/share-page";
import { cn } from "@/lib/utils";

/** 全局导航外壳：桌面端顶部导航栏，移动端顶部标题栏 + 底部标签栏 */
export function AppShell({ children }: { children: React.ReactNode }) {
    const pathname = usePathname() || "/";
    const { t } = useLanguage();
    const { adminOwnNotebookEnabled } = useNavigationPreferences();
    const { setSlot: setMobileHeaderSlot } = useMobileHeaderSlot();
    const { viewingAs } = useAdminViewAs();
    const [weChatGuide, setWeChatGuide] = useState<WeChatShareGuidePayload | null>(null);
    const [manualShare, setManualShare] = useState<ManualCopySharePayload | null>(null);
    const { data: session, status } = useSession();
    const { capabilities } = useAccountCapabilities();
    const isAdmin = session?.user?.role === "admin";
    const delegation = isAdmin ? undefined : capabilities.viewAs;
    useEffect(() => {
        if (isAdmin || delegation) return watchViewAsChanges();
    }, [isAdmin, delegation]);
    const isViewingOther = isAdmin ? Boolean(viewingAs) : Boolean(delegation?.target);
    const ownNotebookDisabled = isAdmin
        ? adminOwnNotebookEnabled !== true
        : Boolean(delegation && capabilities.hideOwnNotebook);
    const showOwnNotebookNav = isViewingOther || !ownNotebookDisabled;
    // 真题库入口仅对管理员或家长（受托查看）账号开放，学生账号不显示
    const canAccessBanks = isAdmin || Boolean(delegation);
    const filterNavItems = <T extends { key: string }>(items: T[]) =>
        canAccessBanks ? items : items.filter((item) => item.key !== "banks");
    const desktopNavItems = showOwnNotebookNav ? filterNavItems(NAV_ITEMS) : COMPACT_NAV_ITEMS;
    const mobileNavItems = showOwnNotebookNav ? filterNavItems(getMobileNavItems()) : COMPACT_NAV_ITEMS;
    const extraNavItems = showOwnNotebookNav ? getExtraNavItems(capabilities) : [];
    const isBare = isBarePath(pathname);
    useSetupRedirect(isAdmin && !isBare);
    usePageTelemetry(pathname, status === "authenticated");
    // 协议升级后管理员必须重新同意；/setup 等无导航页面同样拦截，普通用户不受影响
    const eulaGate = useEulaGate(isAdmin && status === "authenticated");
    const gate = eulaGate.pending && eulaGate.status
        ? <EulaUpgradeDialog status={eulaGate.status} onAccept={eulaGate.accept} />
        : null;

    if (isBare || status === "unauthenticated") {
        return <>{children}{gate}</>;
    }

    const userName = session?.user?.name || session?.user?.email || "";

    return (
        <div className="min-h-screen">
            <header className="sticky top-0 z-40 border-b bg-card/80 backdrop-blur-md supports-[backdrop-filter]:bg-card/70 print:hidden">
                <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-3 sm:px-4 md:h-16 md:gap-3 md:px-8">
                    <Link href="/" className="flex shrink-0 items-center gap-2">
                        <Image src={APP_BRAND.iconSrc} alt="" width={32} height={32} className="rounded-lg" priority unoptimized />
                        {/* 中小屏只显示图标，给导航与「识别任务」入口留出位置 */}
                        <span className="hidden text-base font-semibold tracking-tight lg:inline">{t.pageTitle.base}</span>
                    </Link>

                    {showOwnNotebookNav && <ImportTasksIndicator className="shrink-0" />}

                    {/* 手机端中间插槽：错题本详情页将当前错题本名称与「更多」菜单放入顶栏 */}
                    <div ref={setMobileHeaderSlot} className="flex min-w-0 flex-1 items-center justify-end gap-1 md:hidden" />

                    <nav className="min-w-0 flex-1 overflow-x-auto hidden items-center gap-1 md:flex lg:ml-1">
                        {desktopNavItems.map((item) => {
                            const active = item.match(pathname);
                            const Icon = item.icon;
                            return (
                                <Link
                                    key={item.key}
                                    href={item.href}
                                    className={cn(
                                        "flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-2 text-xs font-medium transition-colors lg:gap-1.5 lg:px-3 lg:text-sm",
                                        active
                                            ? "bg-accent text-accent-foreground"
                                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                    )}
                                    aria-current={active ? "page" : undefined}
                                >
                                    <Icon className="hidden h-4 w-4 lg:block" />
                                    {t.nav[item.key]}
                                </Link>
                            );
                        })}
                        {extraNavItems.map((item) => {
                            const active = item.match(pathname);
                            const Icon = item.icon;
                            return (
                                <Link
                                    key={item.key}
                                    href={item.href}
                                    className={cn(
                                        "flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-1.5 py-2 text-xs font-medium transition-colors lg:gap-1.5 lg:px-3 lg:text-sm",
                                        active
                                            ? "bg-accent text-accent-foreground"
                                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                    )}
                                    aria-current={active ? "page" : undefined}
                                >
                                    <Icon className="hidden h-4 w-4 lg:block" />
                                    {item.label}
                                </Link>
                            );
                        })}
                    </nav>

                    <div className="ml-auto flex items-center gap-1">
                        {isAdmin || delegation ? (
                            <AdminAccountSwitcher delegation={delegation} userName={userName} userEmail={session?.user?.email ?? undefined} />
                        ) : userName && (
                            <span className="mr-2 hidden max-w-40 items-center gap-2 truncate text-sm text-muted-foreground xl:flex">
                                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                                    {userName.slice(0, 1).toUpperCase()}
                                </span>
                                <span className="truncate">{userName}</span>
                            </span>
                        )}
                        {isAdmin && (
                            <Link href="/admin" title={t.nav.admin}>
                                <Button variant="ghost" size="icon" className="rounded-full text-foreground">
                                    <Shield className="h-5 w-5" />
                                    <span className="sr-only">{t.nav.admin}</span>
                                </Button>
                            </Link>
                        )}
                        <AppShellHeaderExtension capabilities={capabilities} />
                        <div className="hidden md:inline-flex">
                            <ThemeToggle />
                        </div>
                        <SettingsDialog />
                        <Button
                            variant="ghost"
                            size="icon"
                            className="hidden rounded-full text-foreground md:inline-flex"
                            onClick={() => void shareCurrentPage({
                                fallbackTitle: t.app.title,
                                copiedMessage: t.app.shareCopied,
                                manualCopyPrompt: t.app.shareCopyManual,
                                wechatGuideMessage: t.app.shareWeChatToast,
                                onWeChatGuide: setWeChatGuide,
                                onManualCopy: setManualShare,
                            })}
                            title={t.app.share}
                            aria-label={t.app.share}
                        >
                            <Share2 className="h-5 w-5" />
                            <span className="sr-only">{t.app.share}</span>
                        </Button>
                    </div>
                </div>
            </header>
            <TelemetryNoticeBanner enabled={isAdmin && status === "authenticated" && !eulaGate.pending} />
            <AdminViewAsBanner delegation={delegation} />

            <div className="pb-mobile-nav md:pb-0">{children}</div>
            {gate}
            <WeChatShareGuide guide={weChatGuide} onClose={() => setWeChatGuide(null)} />
            <ShareFallbackDialog target={manualShare} onClose={() => setManualShare(null)} />

            <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t bg-card/90 backdrop-blur-md md:hidden print:hidden">
                <div className="grid h-16" style={{ gridTemplateColumns: `repeat(${mobileNavItems.length}, minmax(0, 1fr))` }}>
                    {mobileNavItems.map((item) => {
                        const active = item.match(pathname);
                        const Icon = item.icon;
                        return (
                            <Link
                                key={item.key}
                                href={item.href}
                                className={cn(
                                    "flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                                    active ? "text-primary" : "text-muted-foreground"
                                )}
                                aria-current={active ? "page" : undefined}
                            >
                                <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-colors", active && "bg-accent")}>
                                    <Icon className="h-5 w-5" />
                                </span>
                                {t.nav[item.key]}
                            </Link>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
}
