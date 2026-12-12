"use client";

import { AccountLogoutSetting } from "@/components/settings/account-logout-setting";
import { AccountSettings } from "@/components/settings/account-settings";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import type { ThemePreference } from "@/lib/theme";

interface StudentSimpleSettingsProps {
    advancedToolsEnabled: boolean;
    onAdvancedToolsChange: (enabled: boolean) => void;
}

/** 学生账号极简设置页：单页仅展示语言、外观主题、修改密码、高级工具开关与退出登录 */
export function StudentSimpleSettings({ advancedToolsEnabled, onAdvancedToolsChange }: StudentSimpleSettingsProps) {
    const { t, language, setLanguage } = useLanguage();
    const { preference, setPreference } = useTheme();
    const studentMode = t.settings.studentMode;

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
