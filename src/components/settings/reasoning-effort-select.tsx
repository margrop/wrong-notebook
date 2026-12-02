"use client";

import { useId } from "react";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ReasoningEffort, ReasoningLevel } from "@/lib/ai/reasoning";

interface ReasoningEffortSelectProps {
    value?: ReasoningEffort;
    levels: readonly ReasoningLevel[];
    onChange: (value: ReasoningEffort) => void;
}

/** 保留当前设置的显示，可选等级以模型列表为准。 */
export function ReasoningEffortSelect({ value, levels, onChange }: ReasoningEffortSelectProps) {
    const id = useId();
    const { t } = useLanguage();
    const texts = t.settings.ai.reasoning;
    const selected = value ?? 'default';
    const savedLevel = selected !== 'default' && !levels.includes(selected) ? selected : undefined;

    return (
        <div className="space-y-2">
            <Label htmlFor={id}>{texts.label}</Label>
            <select
                id={id}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={selected}
                disabled={!savedLevel && levels.length === 0}
                aria-describedby={`${id}-hint`}
                onChange={(event) => {
                    const next = event.target.value;
                    if (next === 'default') {
                        onChange(next);
                        return;
                    }
                    const level = levels.find((level) => level === next);
                    if (level) onChange(level);
                }}
            >
                <option value="default">{texts.default}</option>
                {savedLevel && (
                    <option value={savedLevel} disabled>{texts.savedLevel.replace('{level}', texts.levels[savedLevel])}</option>
                )}
                {levels.map((level) => (
                    <option key={level} value={level}>{texts.levels[level]}</option>
                ))}
            </select>
            <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                {levels.length === 0 ? texts.unavailableHint : savedLevel ? texts.savedLevelHint : texts.hint}
            </p>
        </div>
    );
}
