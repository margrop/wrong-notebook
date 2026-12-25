"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { AdminOwnNotebookSetting } from "@/components/settings/admin-own-notebook-setting";
import { DuplicateThresholdSetting } from "@/components/settings/duplicate-threshold-setting";
import { GeogebraPreferenceSetting } from "@/components/settings/geogebra-preference-setting";
import { ImportPreferenceSetting } from "@/components/settings/import-preference-setting";
import { MasteryThresholdSetting } from "@/components/settings/mastery-threshold-setting";
import { QuestionGradeSetting } from "@/components/settings/question-grade-setting";
import { SvgAnimationPreferenceSetting } from "@/components/settings/svg-animation-preference-setting";
import { QuestionNumberingSetting } from "@/components/settings/question-numbering-setting";
import { FigureReviewSetting } from "@/components/settings/figure-review-setting";
import { TimeZoneSetting } from "@/components/settings/time-zone-setting";
import { useAdminViewAs } from "@/contexts/AdminViewAsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuestionNumbering } from "@/contexts/QuestionNumberingContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import type { ThemePreference } from "@/lib/theme";
import type { AppConfig } from "@/types/api";

/** AI 识别超时的允许范围（秒） */
const MIN_TIMEOUT_SECONDS = 120;
const MAX_TIMEOUT_SECONDS = 600;

interface GeneralSettingsProps {
    config: AppConfig;
    setConfig: Dispatch<SetStateAction<AppConfig>>;
    isAdmin: boolean;
    /** 配置加载或保存中时禁用全局设置 */
    disabled: boolean;
}

/** 常规设置：拆分为常用偏好与默认折叠的高级设置 */
export function GeneralSettings({ config, setConfig, isAdmin, disabled }: GeneralSettingsProps) {
    const { t, language, setLanguage } = useLanguage();
    const { preference, setPreference } = useTheme();
    const { viewingAs } = useAdminViewAs();
    const { timeZone } = useTimeZone();
    const { numbering } = useQuestionNumbering();
    const [showAdvanced, setShowAdvanced] = useState(false);
    const setTimeoutSeconds = (seconds: number) => setConfig(prev => ({ ...prev, timeouts: { ...prev.timeouts, analyze: seconds * 1000 } }));

    return (
        <div className="space-y-4">
            {/* 常用偏好：默认展开 */}
            <div className="space-y-4 border rounded-lg p-4 bg-muted/30">
                <p className="text-sm font-medium">{t.settings.general.commonPreferencesTitle}</p>

                <div className="space-y-2">
                    <Label>{t.settings?.language || "Language"}</Label>
                    <Select value={language} onValueChange={(val: 'zh' | 'en') => setLanguage(val)}>
                        <SelectTrigger>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="zh">中文 (Chinese)</SelectItem>
                            <SelectItem value="en">English</SelectItem>
                        </SelectContent>
                    </Select>
                </div>

                <div className="space-y-2 pt-4 border-t" data-testid="general-theme-select">
                    <Label>{t.settings.studentMode.themeLabel}</Label>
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

                {isAdmin && (
                    <QuestionNumberingSetting
                        value={config.questionNumbering ?? numbering}
                        onChange={(value) => setConfig((current) => ({ ...current, questionNumbering: value }))}
                        disabled={disabled}
                    />
                )}

                {isAdmin && !viewingAs && <AdminOwnNotebookSetting />}

                {/* 学生端答案折叠与专注模式为管理员全局设置，非管理员视角不再展示禁用项 */}
                {isAdmin && (
                    <>
                        <div className="space-y-2 pt-4 border-t">
                            <div className="flex items-center justify-between gap-4">
                                <Label htmlFor="collapse-answers-for-students">{t.settings.general.collapseAnswersLabel}</Label>
                                <Switch
                                    id="collapse-answers-for-students"
                                    checked={config.collapseAnswersForStudents !== false}
                                    onCheckedChange={(value) => setConfig((current) => ({ ...current, collapseAnswersForStudents: value }))}
                                    disabled={disabled}
                                />
                            </div>
                            <p className="text-xs text-muted-foreground">{t.settings.general.collapseAnswersDesc}</p>
                        </div>

                        <div className="space-y-2 pt-4 border-t">
                            <div className="flex items-center justify-between gap-4">
                                <Label htmlFor="student-focus-mode">{t.settings.general.studentFocusModeLabel}</Label>
                                <Switch
                                    id="student-focus-mode"
                                    checked={config.studentFocusMode === true}
                                    onCheckedChange={(value) => setConfig((current) => ({ ...current, studentFocusMode: value }))}
                                    disabled={disabled}
                                />
                            </div>
                            <p className="text-xs text-muted-foreground">{t.settings.general.studentFocusModeDesc}</p>
                        </div>
                    </>
                )}

                <ImportPreferenceSetting />
                <SvgAnimationPreferenceSetting />
            </div>

            {/* 高级设置：默认折叠，按需一键展开 */}
            <div className="border rounded-lg bg-muted/20">
                <Button
                    type="button"
                    variant="ghost"
                    className="w-full justify-between px-4 py-3 h-auto text-left"
                    aria-expanded={showAdvanced}
                    onClick={() => setShowAdvanced((prev) => !prev)}
                >
                    <div className="space-y-0.5">
                        <div className="text-sm font-medium">{t.settings.general.advancedSettingsTitle}</div>
                        <div className="text-xs text-muted-foreground font-normal">{t.settings.general.advancedSettingsHint}</div>
                    </div>
                    {showAdvanced ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                </Button>

                {showAdvanced && (
                    <div className="space-y-4 px-4 pb-4">
                        {isAdmin && (
                            <>
                                <TimeZoneSetting
                                    value={config.timeZone ?? timeZone}
                                    onChange={(value) => setConfig((current) => ({ ...current, timeZone: value }))}
                                    disabled={disabled}
                                />

                                <FigureReviewSetting
                                    value={config.figureReview === true}
                                    onChange={(value) => setConfig((current) => ({ ...current, figureReview: value }))}
                                    disabled={disabled}
                                />

                                <div className="space-y-2 pt-4 border-t">
                                    <Label>{t.settings?.general?.timeoutLabel || "AI Analysis Timeout (Seconds)"}</Label>
                                    <Input
                                        type="number" inputMode="numeric"
                                        value={config.timeouts?.analyze ? config.timeouts.analyze / 1000 : ''}
                                        onChange={(e) => {
                                            // 输入时不限制范围，失去焦点时再校正
                                            const val = e.target.value === '' ? 0 : parseInt(e.target.value);
                                            setTimeoutSeconds(isNaN(val) ? 0 : val);
                                        }}
                                        onBlur={() => {
                                            const current = (config.timeouts?.analyze || 0) / 1000;
                                            const safe = Math.min(MAX_TIMEOUT_SECONDS, Math.max(MIN_TIMEOUT_SECONDS, current));
                                            if (safe !== current) setTimeoutSeconds(safe);
                                        }}
                                        min={MIN_TIMEOUT_SECONDS}
                                        max={MAX_TIMEOUT_SECONDS}
                                    />
                                    <p className="text-xs text-muted-foreground">
                                        {t.settings?.general?.timeoutDesc || "Increase this value if you experience frequent timeouts during AI analysis."}
                                    </p>
                                </div>
                            </>
                        )}

                        <QuestionGradeSetting />
                        <GeogebraPreferenceSetting />
                        <DuplicateThresholdSetting />
                        <MasteryThresholdSetting />
                    </div>
                )}
            </div>
        </div>
    );
}
