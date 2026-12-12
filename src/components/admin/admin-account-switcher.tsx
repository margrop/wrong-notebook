"use client";

import { useCallback, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, RefreshCw, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAccountViewAs, type ViewAsDelegation } from "@/contexts/AdminViewAsContext";
import type { ViewAsTarget } from "@/contexts/AdminViewAsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { navigateAfterViewAsChange } from "@/lib/admin-view-as";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { cn } from "@/lib/utils";

interface AdminAccountSwitcherProps {
    userName: string;
    userEmail?: string;
    delegation?: ViewAsDelegation;
}

/**
 * 页头身份切换菜单：
 * - 管理员或获授权的账号打开时按需拉取可切换的学生列表；
 * - 切换中头像右上角显示琥珀色圆点，菜单内高亮当前身份并提供返回本人入口。
 */
export function AdminAccountSwitcher({ userName, userEmail, delegation }: AdminAccountSwitcherProps) {
    const { t } = useLanguage();
    const { viewingAs, switchViewingAs, exitViewingAs, exiting } = useAccountViewAs(delegation);
    const [open, setOpen] = useState(false);
    const [accounts, setAccounts] = useState<ViewAsTarget[]>([]);
    const [loading, setLoading] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const [busy, setBusy] = useState(false);
    const fetchSeqRef = useRef(0);

    const fetchAccounts = useCallback(async () => {
        const seq = ++fetchSeqRef.current;
        setLoading(true);
        setLoadError(false);
        try {
            const list = await apiClient.get<ViewAsTarget[]>(delegation?.accountsUrl ?? "/api/admin/users?scope=switchable");
            if (fetchSeqRef.current !== seq) return;
            setAccounts(list);
        } catch (error) {
            if (fetchSeqRef.current !== seq) return;
            frontendLogger.warn("[AdminAccountSwitcher]", "Failed to load switchable accounts", { error });
            setLoadError(true);
        } finally {
            if (fetchSeqRef.current === seq) {
                setLoading(false);
            }
        }
    }, [delegation]);

    const handleOpenChange = (nextOpen: boolean) => {
        setOpen(nextOpen);
        if (nextOpen) {
            void fetchAccounts();
        }
    };

    const handleSwitch = async (account: ViewAsTarget) => {
        if (busy || exiting) return;
        if (viewingAs?.id === account.id) {
            setOpen(false);
            return;
        }
        setBusy(true);
        try {
            const target = await switchViewingAs(account.id, account);
            toast.success((t.admin.viewAs?.switched || "Switched to {name}'s account").replace("{name}", target.name || target.email));
            navigateAfterViewAsChange();
        } catch (error) {
            frontendLogger.error("[AdminAccountSwitcher]", "Failed to switch account from header", { error });
            toast.error(t.admin.viewAs?.enterFailed || t.common.error);
            setBusy(false);
        }
    };

    const handleExit = async () => {
        if (busy || exiting) return;
        setBusy(true);
        try {
            await exitViewingAs();
        } catch (error) {
            frontendLogger.error("[AdminAccountSwitcher]", "Failed to return to admin account", { error });
            toast.error(t.common.error);
            setBusy(false);
        }
    };

    const displayLabel = viewingAs ? (viewingAs.name || viewingAs.email) : userName;
    const avatarSource = displayLabel || userEmail || "A";
    const switchIdentityLabel = t.admin.viewAs?.switchIdentity || "Switch identity";
    const triggerTitle = viewingAs
        ? `${switchIdentityLabel}: ${displayLabel}`
        : switchIdentityLabel;

    return (
        <DropdownMenu open={open} onOpenChange={handleOpenChange}>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || exiting}
                    className={cn(
                        "relative h-9 gap-1.5 rounded-full px-1.5 text-sm font-normal text-muted-foreground hover:text-foreground xl:mr-1 xl:px-2",
                        viewingAs && "text-amber-700 dark:text-amber-300",
                    )}
                    title={triggerTitle}
                    aria-label={triggerTitle}
                    data-testid="admin-account-switcher-trigger"
                >
                    <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                        {avatarSource.slice(0, 1).toUpperCase()}
                        {viewingAs && (
                            <span
                                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-amber-500"
                                data-testid="admin-view-as-indicator"
                            />
                        )}
                    </span>
                    {displayLabel && (
                        <span className="hidden max-w-32 truncate xl:inline">{displayLabel}</span>
                    )}
                    <ChevronDown className="hidden h-3.5 w-3.5 shrink-0 opacity-70 xl:inline" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuLabel className="font-normal">
                    <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-foreground">{userName || userEmail}</span>
                        <Badge variant="secondary" className="shrink-0 text-[10px]">
                            {delegation?.ownerLabel || t.admin.admin}
                        </Badge>
                    </div>
                    {userEmail && userEmail !== userName && (
                        <div className="truncate text-xs text-muted-foreground">{userEmail}</div>
                    )}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                    {switchIdentityLabel}
                </DropdownMenuLabel>

                {loading && accounts.length === 0 ? (
                    <div className="flex items-center justify-center gap-2 px-2 py-4 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{t.admin.viewAs?.loadingUsers || "Loading accounts..."}</span>
                    </div>
                ) : loadError && accounts.length === 0 ? (
                    <DropdownMenuItem
                        onSelect={(event) => {
                            event.preventDefault();
                            void fetchAccounts();
                        }}
                        className="gap-2 text-xs text-destructive focus:text-destructive"
                    >
                        <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                        <span>{t.admin.viewAs?.loadUsersFailed || "Failed to load accounts, click to retry"}</span>
                    </DropdownMenuItem>
                ) : accounts.length === 0 ? (
                    <div className="px-2 py-3 text-center text-xs text-muted-foreground">
                        {t.admin.viewAs?.noSwitchableUsers || "No student accounts available"}
                    </div>
                ) : (
                    <div className="max-h-64 overflow-y-auto">
                        {accounts.map((account) => {
                            const active = viewingAs?.id === account.id;
                            const label = account.name || account.email;
                            return (
                                <DropdownMenuItem
                                    key={account.id}
                                    disabled={busy || exiting}
                                    onSelect={() => {
                                        void handleSwitch(account);
                                    }}
                                    className={cn(active && "bg-accent/70 font-medium")}
                                    data-testid={`switch-account-${account.id}`}
                                >
                                    <Check className={cn("mr-2 h-4 w-4 shrink-0 text-primary", active ? "opacity-100" : "opacity-0")} />
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate">{label}</div>
                                        {account.name && account.email !== account.name && (
                                            <div className="truncate text-xs text-muted-foreground">{account.email}</div>
                                        )}
                                    </div>
                                </DropdownMenuItem>
                            );
                        })}
                    </div>
                )}

                {viewingAs && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            disabled={busy || exiting}
                            onSelect={() => {
                                void handleExit();
                            }}
                            className="text-amber-700 focus:text-amber-800 dark:text-amber-300 dark:focus:text-amber-200"
                            data-testid="switch-account-exit"
                        >
                            <RotateCcw className="mr-2 h-4 w-4 shrink-0" />
                            <span>{delegation?.returnLabel || t.admin.viewAs?.returnToAdmin || "Return to admin"}</span>
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
