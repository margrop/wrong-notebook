"use client";

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useLanguage } from '@/contexts/LanguageContext';

export const TIME_ZONE_PRESETS = [
    { value: 'Asia/Shanghai', zh: '中国标准时间 / 北京 (Asia/Shanghai)', en: 'China Standard Time / Beijing (Asia/Shanghai)' },
    { value: 'Asia/Hong_Kong', zh: '中国香港 (Asia/Hong_Kong)', en: 'Hong Kong (Asia/Hong_Kong)' },
    { value: 'Asia/Taipei', zh: '中国台北 (Asia/Taipei)', en: 'Taipei (Asia/Taipei)' },
    { value: 'Asia/Tokyo', zh: '日本 / 东京 (Asia/Tokyo)', en: 'Tokyo (Asia/Tokyo)' },
    { value: 'Asia/Singapore', zh: '新加坡 (Asia/Singapore)', en: 'Singapore (Asia/Singapore)' },
    { value: 'Europe/London', zh: '英国 / 伦敦 (Europe/London)', en: 'London (Europe/London)' },
    { value: 'America/New_York', zh: '美国东部 / 纽约 (America/New_York)', en: 'New York (America/New_York)' },
    { value: 'America/Los_Angeles', zh: '美国西部 / 洛杉矶 (America/Los_Angeles)', en: 'Los Angeles (America/Los_Angeles)' },
    { value: 'UTC', zh: '协调世界时 (UTC)', en: 'UTC' },
] as const;

const CUSTOM_TIME_ZONE_VALUE = '__custom__';
const PRESET_SET = new Set<string>(TIME_ZONE_PRESETS.map((z) => z.value));

interface TimeZoneSettingProps {
    value: string;
    onChange: (value: string) => void;
    disabled: boolean;
}

export function TimeZoneSetting({ value, onChange, disabled }: TimeZoneSettingProps) {
    const { t, language } = useLanguage();
    const isPreset = PRESET_SET.has(value);
    const [forceCustom, setForceCustom] = useState(false);
    const isCustomMode = forceCustom || (Boolean(value) && !isPreset);

    const handleSelectChange = (selected: string) => {
        if (selected === CUSTOM_TIME_ZONE_VALUE) {
            setForceCustom(true);
            return;
        }
        setForceCustom(false);
        onChange(selected);
    };

    return (
        <div className="space-y-2 pt-4 border-t">
            <Label htmlFor="app-time-zone-select">{t.settings.general.timeZoneLabel}</Label>
            <Select
                value={isCustomMode ? CUSTOM_TIME_ZONE_VALUE : (value || 'Asia/Shanghai')}
                onValueChange={handleSelectChange}
                disabled={disabled}
            >
                <SelectTrigger id="app-time-zone-select">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {TIME_ZONE_PRESETS.map((zone) => (
                        <SelectItem key={zone.value} value={zone.value}>
                            {language === 'zh' ? zone.zh : zone.en}
                        </SelectItem>
                    ))}
                    <SelectItem value={CUSTOM_TIME_ZONE_VALUE}>
                        {t.settings.general.timeZoneCustomOption}
                    </SelectItem>
                </SelectContent>
            </Select>
            {isCustomMode && (
                <Input
                    id="app-time-zone"
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                    disabled={disabled}
                    placeholder={t.settings.general.timeZoneCustomPlaceholder}
                />
            )}
            <p className="text-xs text-muted-foreground">{t.settings.general.timeZoneDesc}</p>
        </div>
    );
}
