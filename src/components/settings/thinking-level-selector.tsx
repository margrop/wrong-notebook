"use client";

import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import { THINKING_LEVELS } from "@/lib/ai/thinking-level";
import type { ThinkingLevel } from "@/lib/ai/thinking-level";

/** Radix Select 不接受空字符串值，用哨兵表示「默认（未设置）」 */
const FOLLOW_DEFAULT = '__default__';

const BASIC_THINKING_LEVELS: readonly ThinkingLevel[] = ['low', 'medium', 'high'];

interface ThinkingLevelSelectorProps {
    value?: ThinkingLevel;
    onChange: (level: ThinkingLevel | undefined) => void;
    /** 当前模型是否支持思考等级；false 时只保留默认与已保存的档位 */
    supported: boolean;
    /** 当前模型支持的思考等级列表；缺省时回退到基础三档 */
    levels?: readonly ThinkingLevel[];
}

/** 按模型列表反馈的能力选择思考等级；留空沿用服务商默认行为 */
export function ThinkingLevelSelector({ value, onChange, supported, levels }: ThinkingLevelSelectorProps) {
    const { t } = useLanguage();
    const texts = t.settings?.ai;
    const availableLevels: readonly ThinkingLevel[] = supported
        ? (levels && levels.length > 0 ? levels : BASIC_THINKING_LEVELS)
        : [];
    const savedLevelMissing = value !== undefined && !availableLevels.includes(value);

    // 当前模型不支持思考且没有历史遗留档位时直接隐藏，减少设置页噪音
    if (!supported && value === undefined) return null;

    return (
        <div className="space-y-2">
            <Label>{texts?.thinkingLevel || "Thinking level"}</Label>
            <Select
                value={value ?? FOLLOW_DEFAULT}
                onValueChange={(next) => onChange(next === FOLLOW_DEFAULT ? undefined : THINKING_LEVELS.find((level) => level === next))}
            >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                    <SelectItem value={FOLLOW_DEFAULT}>{texts?.thinkingLevelDefault || "Default (unset)"}</SelectItem>
                    {availableLevels.map((level) => (
                        <SelectItem key={level} value={level}>
                            {texts?.thinkingLevels?.[level] || level}
                        </SelectItem>
                    ))}
                    {savedLevelMissing && (
                        <SelectItem value={value}>{texts?.thinkingLevels?.[value] || value}</SelectItem>
                    )}
                </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
                {supported
                    ? (texts?.thinkingLevelHint || "Chosen from the capability reported in the provider's model list. Leave unset to use the provider default.")
                    : (texts?.thinkingLevelUnsupported || "The current model does not report thinking support. Options follow the model list after a refresh.")}
            </p>
        </div>
    );
}
