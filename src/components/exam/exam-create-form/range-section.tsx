"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import {
    EXAM_FORM_DIFFICULTIES as DIFFICULTIES,
    EXAM_FORM_MAX_COUNT,
    EXAM_FORM_SCOPES as SCOPES,
    clampExamCount,
} from "@/lib/exam/exam-form-preferences";
import type { ExamFormDifficulty, ExamFormPreferences } from "@/lib/exam/exam-form-preferences";

interface RangeSectionProps {
    mode: ExamFormPreferences["mode"];
    source: ExamFormPreferences["source"];
    scope: ExamFormPreferences["scope"];
    count: number;
    difficulty: ExamFormDifficulty;
    onUpdatePreferences: (patch: Partial<ExamFormPreferences>) => void;
}

/** 题目范围、题数与难度：范围只在错题本来源下出现，难度只在举一反三模式下出现 */
export function RangeSection({ mode, source, scope, count, difficulty, onUpdatePreferences }: RangeSectionProps) {
    const { t } = useLanguage();
    const difficultyLabels = t.practice.difficulty as Record<string, string>;
    return (
        <div className={`grid gap-4 ${mode === "generate" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
            {source === "error-items" && (
                <div className="space-y-2">
                    <Label>{t.exam.scope}</Label>
                    <div className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1">
                        {SCOPES.map((value) => (
                            <button
                                key={value}
                                type="button"
                                onClick={() => onUpdatePreferences({ scope: value })}
                                className={`rounded px-2 py-1.5 text-sm transition-colors ${scope === value ? "bg-background shadow-sm font-medium" : "text-muted-foreground"}`}
                            >
                                {t.exam.scopes[value]}
                            </button>
                        ))}
                    </div>
                </div>
            )}
            <div className="space-y-2">
                <Label htmlFor="exam-count">{t.exam.count}</Label>
                <Input
                    id="exam-count"
                    type="number" inputMode="numeric"
                    min={1}
                    max={EXAM_FORM_MAX_COUNT}
                    value={count}
                    onChange={(e) => onUpdatePreferences({ count: clampExamCount(parseInt(e.target.value, 10) || 1) })}
                />
            </div>
            {mode === "generate" && (
                <div className="space-y-2">
                    <Label htmlFor="exam-difficulty">{t.exam.difficulty}</Label>
                    <select
                        id="exam-difficulty"
                        value={difficulty}
                        onChange={(e) => onUpdatePreferences({ difficulty: e.target.value as ExamFormDifficulty })}
                        className="h-9 w-full rounded-md border bg-background px-3 text-base md:text-sm"
                    >
                        {DIFFICULTIES.map((value) => (
                            <option key={value} value={value}>{difficultyLabels[value]}</option>
                        ))}
                    </select>
                </div>
            )}
        </div>
    );
}
