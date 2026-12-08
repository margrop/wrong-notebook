"use client";

import type { Dispatch, SetStateAction } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { AdminOwnNotebookSetting } from "@/components/settings/admin-own-notebook-setting";
import { DuplicateThresholdSetting } from "@/components/settings/duplicate-threshold-setting";
import { GeogebraPreferenceSetting } from "@/components/settings/geogebra-preference-setting";
import { ImportPreferenceSetting } from "@/components/settings/import-preference-setting";
import { MasteryThresholdSetting } from "@/components/settings/mastery-threshold-setting";
import { MobileNavPreferenceSetting } from "@/components/settings/mobile-nav-preference-setting";
import { QuestionGradeSetting } from "@/components/settings/question-grade-setting";
import { SvgAnimationPreferenceSetting } from "@/components/settings/svg-animation-preference-setting";
import { QuestionNumberingSetting } from "@/components/settings/question-numbering-setting";
import { FigureReviewSetting } from "@/components/settings/figure-review-setting";
import { TimeZoneSetting } from "@/components/settings/time-zone-setting";
import { useAdminViewAs } from "@/contexts/AdminViewAsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuestionNumbering } from "@/contexts/QuestionNumberingContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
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

/** 常规设置：界面语言、时区、AI 超时（管理员）以及个人偏好 */
export function GeneralSettings({ config, setConfig, isAdmin, disabled }: GeneralSettingsProps) {
    const { t, language, setLanguage } = useLanguage();
    const { viewingAs } = useAdminViewAs();
    const { timeZone } = useTimeZone();
    const { numbering } = useQuestionNumbering();
    const setTimeoutSeconds = (seconds: number) => setConfig(prev => ({ ...prev, timeouts: { ...prev.timeouts, analyze: seconds * 1000 } }));

    return (
        <div className="space-y-4 border rounded-lg p-4 bg-muted/30">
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

            <TimeZoneSetting value={config.timeZone ?? timeZone} onChange={(value) => setConfig((current) => ({ ...current, timeZone: value }))} disabled={!isAdmin || disabled} />

            <QuestionNumberingSetting value={config.questionNumbering ?? numbering} onChange={(value) => setConfig((current) => ({ ...current, questionNumbering: value }))} disabled={!isAdmin || disabled} />

            {isAdmin && !viewingAs && <AdminOwnNotebookSetting />}

            <MobileNavPreferenceSetting />

            <FigureReviewSetting value={config.figureReview === true} onChange={(value) => setConfig((current) => ({ ...current, figureReview: value }))} disabled={!isAdmin || disabled} />
            {/* 学生端答案折叠为全局设置，管理员可关闭；管理员自身视角始终展开 */}
            <div className="space-y-2 pt-4 border-t">
                <div className="flex items-center justify-between gap-4">
                    <Label htmlFor="collapse-answers-for-students">{t.settings.general.collapseAnswersLabel}</Label>
                    <Switch
                        id="collapse-answers-for-students"
                        checked={config.collapseAnswersForStudents !== false}
                        onCheckedChange={(value) => setConfig((current) => ({ ...current, collapseAnswersForStudents: value }))}
                        disabled={!isAdmin || disabled}
                    />
                </div>
                <p className="text-xs text-muted-foreground">{t.settings.general.collapseAnswersDesc}</p>
            </div>
            {/* AI 超时是全局配置，只有管理员可以修改 */}
            {isAdmin && (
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
            )}

            <ImportPreferenceSetting />
            <QuestionGradeSetting />
            <SvgAnimationPreferenceSetting />
            <GeogebraPreferenceSetting />
            <DuplicateThresholdSetting />
            <MasteryThresholdSetting />
        </div>
    );
}
