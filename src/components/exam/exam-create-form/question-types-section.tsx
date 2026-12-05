"use client";

import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { NO_QUESTION_TYPE } from "@/lib/question/question-type";
import type { QuestionTypeOption } from "@/lib/question/custom-question-type";

interface QuestionTypesSectionProps {
    questionTypes: string[];
    typeOptions: QuestionTypeOption[];
    onToggle: (type: string) => void;
}

/** 题型多选：内置与自定义题型，外加「未设置」 */
export function QuestionTypesSection({ questionTypes, typeOptions, onToggle }: QuestionTypesSectionProps) {
    const { t } = useLanguage();
    return (
        <div className="space-y-2">
            <Label>{t.questionType.label}</Label>
            <div className="flex flex-wrap gap-2">
                {typeOptions.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        onClick={() => onToggle(option.value)}
                        className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                            questionTypes.includes(option.value)
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-input bg-background hover:bg-muted"
                        }`}
                    >
                        {option.label}
                    </button>
                ))}
                <button
                    type="button"
                    onClick={() => onToggle(NO_QUESTION_TYPE)}
                    className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                        questionTypes.includes(NO_QUESTION_TYPE)
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-input bg-background hover:bg-muted"
                    }`}
                >
                    {t.questionType.notSet}
                </button>
            </div>
            <p className="text-xs text-muted-foreground">{t.exam.questionTypesHint}</p>
        </div>
    );
}
