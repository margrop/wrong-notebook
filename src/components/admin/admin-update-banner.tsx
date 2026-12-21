"use client";

import { useEffect, useState } from "react";
import { ArrowUpCircle, X } from "lucide-react";
import { AdminUpdateDialog } from "@/components/admin/admin-update-dialog";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import type { UpdateCheckResult } from "@/lib/update-check-version";

const DISMISSED_STORAGE_KEY = "wn-dismissed-update-version";

function readDismissedVersion(): string | null {
    try {
        return window.localStorage.getItem(DISMISSED_STORAGE_KEY);
    } catch {
        return null;
    }
}

function saveDismissedVersion(version: string): void {
    try {
        window.localStorage.setItem(DISMISSED_STORAGE_KEY, version);
    } catch {
        // 隐私模式等场景下写入失败时仅在当前会话隐藏
    }
}

/** 管理后台顶部新版本提醒条：仅管理员可见，支持查看升级指引与按版本号忽略 */
export function AdminUpdateBanner() {
    const { t } = useLanguage();
    const [update, setUpdate] = useState<UpdateCheckResult | null>(null);
    const [dismissed, setDismissed] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);

    useEffect(() => {
        let active = true;
        apiClient.get<UpdateCheckResult>("/api/admin/update-check")
            .then((result) => {
                if (!active) return;
                if (result.enabled && result.status === "ok" && result.hasUpdate && result.latestVersion) {
                    if (readDismissedVersion() === result.latestVersion) {
                        setDismissed(true);
                    }
                    setUpdate(result);
                }
            })
            .catch(() => {
                // 更新提醒为非关键提示，请求失败时静默隐藏
            });
        return () => {
            active = false;
        };
    }, []);

    if (!update || !update.hasUpdate || !update.latestVersion || dismissed) {
        return null;
    }

    const updateText = t.settings?.about?.update;

    const handleDismiss = () => {
        if (update.latestVersion) {
            saveDismissedVersion(update.latestVersion);
        }
        setDismissed(true);
    };

    return (
        <>
            <div
                role="status"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm"
            >
                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    <ArrowUpCircle className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5 sm:mt-0" />
                    <div className="min-w-0">
                        <span className="font-medium text-foreground">
                            {(updateText?.bannerTitle || "New version v{version} available")
                                .replace("{version}", update.latestVersion)}
                        </span>
                        <span className="ml-2 text-xs text-muted-foreground">
                            {(updateText?.currentLabel || "Current: v{current}")
                                .replace("{current}", update.currentVersion)}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <Button
                        type="button"
                        size="sm"
                        variant="default"
                        className="h-8"
                        onClick={() => setDialogOpen(true)}
                    >
                        {updateText?.viewDetails || "View Update"}
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 text-muted-foreground"
                        onClick={handleDismiss}
                    >
                        <X className="h-3.5 w-3.5 mr-1" />
                        {updateText?.dismiss || "Ignore"}
                    </Button>
                </div>
            </div>

            <AdminUpdateDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                update={update}
            />
        </>
    );
}
