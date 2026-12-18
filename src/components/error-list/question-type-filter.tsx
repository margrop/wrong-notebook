"use client";

import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { QUESTION_TYPES, QUESTION_TYPE_NAMES_EN, QUESTION_TYPE_NAMES_ZH, NO_QUESTION_TYPE, filterQuestionTypesForSubject } from "@/lib/question/question-type";
import { buildQuestionTypeOptions } from "@/lib/question/custom-question-type";
import { useQuestionTypes } from "@/lib/hooks/use-question-types";

interface QuestionTypeFilterProps {
    value: string[];
    onChange: (value: string[]) => void;
    subjectName?: string;
}

/** 按题型多选筛选的标签按钮，含「未设置」选项（NO_QUESTION_TYPE 占位值） */
export function QuestionTypeFilter({ value, onChange, subjectName }: QuestionTypeFilterProps) {
    const { t, language } = useLanguage();
    const { types: customTypes } = useQuestionTypes();
    const typeOptions = buildQuestionTypeOptions(
        customTypes,
        language,
        filterQuestionTypesForSubject(QUESTION_TYPES, subjectName, value),
        language === "zh" ? QUESTION_TYPE_NAMES_ZH : QUESTION_TYPE_NAMES_EN,
        { subject: subjectName, selected: value },
    );

    const toggle = (type: string) => {
        onChange(value.includes(type) ? value.filter((v) => v !== type) : [...value, type]);
    };

    return (
        <div className="flex flex-wrap gap-2">
            {typeOptions.map((option) => (
                <Button
                    key={option.value}
                    type="button"
                    variant={value.includes(option.value) ? "default" : "outline"}
                    size="sm"
                    className="rounded-full"
                    onClick={() => toggle(option.value)}
                >
                    {option.label}
                </Button>
            ))}
            <Button
                type="button"
                variant={value.includes(NO_QUESTION_TYPE) ? "default" : "outline"}
                size="sm"
                className="rounded-full"
                onClick={() => toggle(NO_QUESTION_TYPE)}
            >
                {t.questionType.notSet}
            </Button>
        </div>
    );
}
