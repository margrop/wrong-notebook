"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { AccountLogoutSetting } from "@/components/settings/account-logout-setting";
import { AccountSettings } from "@/components/settings/account-settings";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { downloadFile } from "@/lib/download-file";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import type { ThemePreference } from "@/lib/theme";

interface StudentSimpleSettingsProps {
    advancedToolsEnabled: boolean;
    onAdvancedToolsChange: (enabled: boolean) => void;
}

/** 学生账号极简设置页：单页仅展示语言、外观主题、导出个人数据、修改密码、高级工具开关与退出登录 */
export function StudentSimpleSettings({ advancedToolsEnabled, onAdvancedToolsChange }: StudentSimpleSettingsProps) {
    const { t, language, setLanguage } = useLanguage();
    const { preference, setPreference } = useTheme();
    const [exporting, setExporting] = useState(false);
    const studentMode = t.settings.studentMode;

    const handleExportMyData = async () => {
        setExporting(true);
        try {
            const saved = await downloadFile('/api/export?compress=gzip', 'wrong-notebook-export.json');
            if (saved) toast.success(t.settings?.exportSuccess || "Export successful");
        } catch (error) {
            frontendLogger.error('[StudentSimpleSettings]', 'Export failed', { error });
            toast.error(t.settings?.exportFailed || "Export failed");
        } finally {
            setExporting(false);
        }
    };

    return (
        <div className="space-y-4 py-2" data-testid="student-simple-settings">
            <div className="space-y-4 rounded-lg border bg-muted/30 p-4">
                <div className="space-y-2">
                    <Label>{t.settings?.language || "Language"}</Label>
                    <Select value={language} onValueChange={(val: "zh" | "en") => setLanguage(val)}>
                        <SelectTrigger>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="zh">中文 (Chinese)</SelectItem>
                            <SelectItem value="en">English</SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                <div className="space-y-2 border-t pt-4">
                    <Label>{studentMode.themeLabel}</Label>
                    <Select value={preference} onValueChange={(val: ThemePreference) => setPreference(val)}>
                        <SelectTrigger>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="system">{t.theme.system}</SelectItem>
                            <SelectItem value="light">{t.theme.light}</SelectItem>
                            <SelectItem value="dark">{t.theme.dark}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                <div className="space-y-1.5 border-t pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                            <Label>{studentMode.exportMyDataLabel}</Label>
                            <p className="text-xs text-muted-foreground">{studentMode.exportMyDataDesc}</p>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            data-testid="student-export-data-button"
                            disabled={exporting}
                            onClick={() => void handleExportMyData()}
                        >
                            {exporting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1.5 h-3.5 w-3.5" />}
                            {studentMode.exportMyDataButton}
                        </Button>
                    </div>
                </div>

                <div className="space-y-1.5 border-t pt-4">
                    <div className="flex items-center justify-between gap-4">
                        <Label htmlFor="student-advanced-tools">{studentMode.advancedToolsLabel}</Label>
                        <Switch
                            id="student-advanced-tools"
                            checked={advancedToolsEnabled}
                            onCheckedChange={onAdvancedToolsChange}
                        />
                    </div>
                    <p className="text-xs text-muted-foreground">{studentMode.advancedToolsDesc}</p>
                </div>
            </div>

            <AccountSettings />
            <AccountLogoutSetting />
        </div>
    );
}
