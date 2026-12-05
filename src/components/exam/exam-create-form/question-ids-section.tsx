"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import {
    EXAM_FORM_LAST_RESULTS as LAST_RESULTS,
    EXAM_FORM_PICK_RULES as PICK_RULES,
} from "@/lib/exam/exam-form-preferences";
import type { ExamFormPreferences } from "@/lib/exam/exam-form-preferences";

interface QuestionIdsSectionProps {
    source: ExamFormPreferences["source"];
    questionIdsText: string;
    pickRule: ExamFormPreferences["pickRule"];
    lastResult: ExamFormPreferences["lastResult"];
    onQuestionIdsChange: (text: string) => void;
    onUpdatePreferences: (patch: Partial<ExamFormPreferences>) => void;
}

/** 指定题号、抽题规则与上次作答结果；题号与上次结果只在错题本来源下出现 */
export function QuestionIdsSection({
    source,
    questionIdsText,
    pickRule,
    lastResult,
    onQuestionIdsChange,
    onUpdatePreferences,
}: QuestionIdsSectionProps) {
    const { t } = useLanguage();
    return (
        <>
            {source === "error-items" && (
                <div className="space-y-2">
                    <Label htmlFor="exam-question-ids">{t.exam.questionIds}</Label>
                    <Input
                        id="exam-question-ids"
                        value={questionIdsText}
                        onChange={(e) => onQuestionIdsChange(e.target.value)}
                        placeholder={t.exam.questionIdsPlaceholder}
                    />
                    <p className="text-xs text-muted-foreground">{t.exam.questionIdsHint}</p>
                </div>
            )}

            <div className="space-y-2">
                <Label>{t.exam.pickRule}</Label>
                <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1 sm:max-w-sm">
                    {PICK_RULES.map((value) => (
                        <button
                            key={value}
                            type="button"
                            onClick={() => onUpdatePreferences({ pickRule: value })}
                            className={`rounded px-2 py-1.5 text-sm transition-colors ${pickRule === value ? "bg-background shadow-sm font-medium" : "text-muted-foreground"}`}
                        >
                            {t.exam.pickRules[value]}
                        </button>
                    ))}
                </div>
                <p className="text-xs text-muted-foreground">{t.exam.pickRuleHints[pickRule]}</p>
            </div>

            {source === "error-items" && (
                <div className="space-y-2">
                    <Label>{t.exam.lastResult}</Label>
                    <div className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1 sm:max-w-sm">
                        {LAST_RESULTS.map((value) => (
                            <button
                                key={value}
                                type="button"
                                onClick={() => onUpdatePreferences({ lastResult: value })}
                                className={`rounded px-2 py-1.5 text-sm transition-colors ${lastResult === value ? "bg-background shadow-sm font-medium" : "text-muted-foreground"}`}
                            >
                                {t.exam.lastResults[value]}
                            </button>
                        ))}
                    </div>
                    <p className="text-xs text-muted-foreground">{t.exam.lastResultHint}</p>
                </div>
            )}
        </>
    );
}
