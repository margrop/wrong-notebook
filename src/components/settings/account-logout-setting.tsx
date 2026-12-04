"use client";

import { signOut } from "next-auth/react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { confirmDialog } from "@/lib/feedback";

/** 账户设置中的退出登录入口 */
export function AccountLogoutSetting() {
    const { t } = useLanguage();

    const handleLogout = async () => {
        if (!(await confirmDialog(t.app.logoutConfirm, { destructive: true }))) return;
        await signOut({ callbackUrl: "/login" });
    };

    return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
            <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-sm font-medium">
                    <LogOut className="h-4 w-4" />
                    {t.app.logout}
                </div>
                <p className="text-xs text-muted-foreground">
                    {t.settings.account.logoutDesc}
                </p>
            </div>
            <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => void handleLogout()}
            >
                <LogOut className="h-4 w-4" />
                {t.app.logout}
            </Button>
        </div>
    );
}
