"use client";

import { useEffect, useState } from "react";
import { ArrowUpCircle, CheckCircle2, ExternalLink, Info, Loader2, MessageSquareText, RefreshCw, ScrollText } from "lucide-react";
import { AdminUpdateDialog } from "@/components/admin/admin-update-dialog";
import { GithubIcon } from "@/components/icons/github-icon";
import { AndroidAppSetting } from "@/components/settings/android-app-setting";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { PROJECT_REPO_URL } from "@/lib/constants/project";
import type { UpdateCheckResult } from "@/lib/update-check-version";

interface AboutSettingsProps {
    isAdmin?: boolean;
}

/** 关于：版本号、管理员更新检查、安卓 App 与项目链接 */
export function AboutSettings({ isAdmin = false }: AboutSettingsProps) {
    const { t } = useLanguage();
    const [version, setVersion] = useState("");
    const [checking, setChecking] = useState(false);
    const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
    const [dialogOpen, setDialogOpen] = useState(false);

    useEffect(() => {
        fetch("/api/version")
            .then((res) => res.json())
            .then((data) => setVersion(data.version))
            .catch(() => {});
    }, []);

    useEffect(() => {
        if (!isAdmin) return;
        let active = true;
        apiClient.get<UpdateCheckResult>("/api/admin/update-check")
            .then((result) => {
                if (active) setUpdateResult(result);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [isAdmin]);

    const handleCheckUpdates = async () => {
        setChecking(true);
        try {
            const result = await apiClient.get<UpdateCheckResult>("/api/admin/update-check?force=1");
            setUpdateResult(result);
        } catch {
            setUpdateResult({
                enabled: true,
                status: "error",
                currentVersion: version || "unknown",
                latestVersion: null,
                latestTag: null,
                hasUpdate: false,
                publishedAt: null,
                downloadUrl: "https://www.ponynote.com/download/",
                releaseUrl: null,
                highlights: [],
                deploymentType: "source",
                checkedAt: new Date().toISOString(),
                cached: false,
            });
        } finally {
            setChecking(false);
        }
    };

    const updateText = t.settings?.about?.update;

    const links = [
        { href: PROJECT_REPO_URL, icon: GithubIcon, label: t.settings?.about?.github || "GitHub Repository" },
        { href: `${PROJECT_REPO_URL}/releases`, icon: ScrollText, label: t.settings?.about?.releaseNotes || "Release Notes" },
        { href: `${PROJECT_REPO_URL}/issues`, icon: MessageSquareText, label: t.settings?.about?.feedback || "Feedback" },
    ];

    return (
        <div className="flex flex-col items-center justify-center space-y-6 py-8 text-center bg-muted/30 rounded-lg border">
            <div className="space-y-2">
                <h3 className="text-2xl font-bold">{t.app?.title || "PonyNote"}</h3>
                <p className="text-muted-foreground">
                    {t.settings?.about?.desc || "AI-powered learning assistant"}
                </p>
            </div>

            <div className="flex flex-col items-center gap-2.5">
                <div className="flex items-center space-x-2 text-sm text-muted-foreground border px-4 py-2 rounded-full bg-background">
                    <Info className="h-4 w-4" />
                    <span>{t.settings?.about?.version || "Version"}: v{version || "unknown"}</span>
                </div>

                {isAdmin && updateResult?.enabled !== false && (
                    <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
                        {updateResult?.status === "ok" && updateResult.hasUpdate && updateResult.latestVersion && (
                            <Button
                                type="button"
                                size="sm"
                                variant="default"
                                className="h-7 gap-1.5 text-xs"
                                onClick={() => setDialogOpen(true)}
                            >
                                <ArrowUpCircle className="h-3.5 w-3.5" />
                                {(updateText?.availableBadge || "New version v{version}")
                                    .replace("{version}", updateResult.latestVersion)}
                            </Button>
                        )}
                        {updateResult?.status === "ok" && !updateResult.hasUpdate && (
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {updateText?.upToDate || "Up to date"}
                            </span>
                        )}
                        {updateResult?.status === "error" && (
                            <span className="text-muted-foreground">
                                {updateText?.checkFailed || "Unable to check for updates right now"}
                            </span>
                        )}
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2.5 text-xs gap-1"
                            disabled={checking}
                            onClick={handleCheckUpdates}
                        >
                            {checking ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            {checking
                                ? (updateText?.checking || "Checking...")
                                : (updateText?.checkNow || "Check for updates")}
                        </Button>
                    </div>
                )}
            </div>

            <AndroidAppSetting />

            <div className="flex flex-col sm:flex-row flex-wrap justify-center gap-4 w-full sm:w-auto px-4 sm:px-0">
                {links.map(({ href, icon: Icon, label }) => (
                    <Button key={href} variant="outline" asChild className="gap-2 w-full sm:w-auto">
                        <a href={href} target="_blank" rel="noopener noreferrer">
                            <Icon className="h-4 w-4" />
                            {label}
                            <ExternalLink className="h-3 w-3 ml-1 opacity-50" />
                        </a>
                    </Button>
                ))}
            </div>

            <p className="text-xs text-muted-foreground mt-8">
                {t.settings?.about?.copyright || "© 2026 margrop · Based on wttwins/wrong-notebook · MIT License"}
            </p>

            {isAdmin && updateResult && updateResult.hasUpdate && (
                <AdminUpdateDialog
                    open={dialogOpen}
                    onOpenChange={setDialogOpen}
                    update={updateResult}
                />
            )}
        </div>
    );
}
