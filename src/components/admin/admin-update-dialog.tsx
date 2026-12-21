"use client";

import { useState } from "react";
import { Check, Copy, Download, ExternalLink, ScrollText, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import type { DeploymentType, UpdateCheckResult } from "@/lib/update-check-version";

interface AdminUpdateDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    update: UpdateCheckResult;
}

const DEPLOYMENT_COMMANDS: Partial<Record<DeploymentType, string>> = {
    docker: "docker compose pull && docker compose up -d",
    npm: "npm install -g wrong-notebook@latest",
};

/** 新版本详情与按部署形态展示的升级指引弹窗（仅管理员使用） */
export function AdminUpdateDialog({ open, onOpenChange, update }: AdminUpdateDialogProps) {
    const { t } = useLanguage();
    const [copied, setCopied] = useState(false);
    const updateText = t.settings?.about?.update;
    const command = DEPLOYMENT_COMMANDS[update.deploymentType];

    const handleCopy = async () => {
        if (!command) return;
        try {
            await navigator.clipboard.writeText(command);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            // 剪贴板不可用时保持静默，用户仍可手动选中命令文本
        }
    };

    const guideText = (() => {
        switch (update.deploymentType) {
            case "docker":
                return updateText?.guideDocker || "Pull the latest image and recreate the container:";
            case "npm":
                return updateText?.guideNpm || "Update the global npm package and restart the service:";
            case "desktop":
                return updateText?.guideDesktop || "Download the latest installer from the official download page and install over the existing version.";
            case "android":
                return updateText?.guideAndroid || "Download the latest APK from the official download page and install over the existing app.";
            default:
                return updateText?.guideSource || "Pull the latest release tag or download the installer from the official download page.";
        }
    })();

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>
                        {(updateText?.dialogTitle || "New version v{version} available")
                            .replace("{version}", update.latestVersion || "")}
                    </DialogTitle>
                    <DialogDescription>
                        {(updateText?.versionCompare || "Current version: v{current} → Latest: v{latest}")
                            .replace("{current}", update.currentVersion)
                            .replace("{latest}", update.latestVersion || "")}
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-1 text-sm">
                    {update.highlights.length > 0 && (
                        <div className="space-y-2">
                            <p className="font-medium text-foreground">
                                {updateText?.highlightsTitle || "Highlights"}
                            </p>
                            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                                {update.highlights.map((item) => (
                                    <li key={item}>{item}</li>
                                ))}
                            </ul>
                        </div>
                    )}

                    <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
                        <p className="font-medium text-foreground">
                            {updateText?.howToUpgrade || "How to upgrade"}
                        </p>
                        <p className="text-muted-foreground">{guideText}</p>
                        {command && (
                            <div className="flex items-center gap-2 rounded-md border bg-background px-3 py-2 font-mono text-xs">
                                <code className="flex-1 overflow-x-auto select-all">{command}</code>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 shrink-0"
                                    onClick={handleCopy}
                                >
                                    {copied ? (
                                        <>
                                            <Check className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                                            {updateText?.copied || "Copied"}
                                        </>
                                    ) : (
                                        <>
                                            <Copy className="h-3.5 w-3.5 mr-1" />
                                            {updateText?.copyCommand || "Copy"}
                                        </>
                                    )}
                                </Button>
                            </div>
                        )}
                    </div>

                    <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>
                            {updateText?.backupTip || "Back up your data under Settings → Data & Backup before upgrading."}
                        </span>
                    </div>
                </div>

                <DialogFooter className="flex-col sm:flex-row gap-2">
                    {update.releaseUrl && (
                        <Button variant="outline" asChild className="gap-1.5">
                            <a href={update.releaseUrl} target="_blank" rel="noopener noreferrer">
                                <ScrollText className="h-4 w-4" />
                                {updateText?.viewReleaseNotes || "Release Notes"}
                                <ExternalLink className="h-3 w-3 opacity-60" />
                            </a>
                        </Button>
                    )}
                    <Button asChild className="gap-1.5">
                        <a href={update.downloadUrl} target="_blank" rel="noopener noreferrer">
                            <Download className="h-4 w-4" />
                            {updateText?.goDownload || "Download Page"}
                            <ExternalLink className="h-3 w-3 opacity-80" />
                        </a>
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
