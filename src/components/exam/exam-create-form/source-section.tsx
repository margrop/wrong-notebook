"use client";

import { Label } from "@/components/ui/label";
import { TagInput } from "@/components/tag-input";
import { useLanguage } from "@/contexts/LanguageContext";
import { EXAM_FORM_SOURCES as SOURCES } from "@/lib/exam/exam-form-preferences";
import { gradeNumberLabel } from "@/lib/grade-options";
import type { ExamFormPreferences } from "@/lib/exam/exam-form-preferences";
import type { PaperGroup } from "@/lib/hooks/use-paper-groups";

interface SourceSectionProps {
    source: ExamFormPreferences["source"];
    tagNames: string[];
    paperLevelIds: string[];
    paperGroups: PaperGroup[];
    groupsLoading: boolean;
    bankGrades: number[];
    availableBankGrades: number[];
    onUpdatePreferences: (patch: Partial<ExamFormPreferences>) => void;
    onTagNamesChange: (tags: string[]) => void;
    onTogglePaperGroup: (id: string) => void;
    onToggleBankGrade: (grade: number) => void;
    onClearBankGrades: () => void;
}

/** 题目来源、知识点与卷别筛选 */
export function SourceSection({
    source,
    tagNames,
    paperLevelIds,
    paperGroups,
    groupsLoading,
    bankGrades,
    availableBankGrades,
    onUpdatePreferences,
    onTagNamesChange,
    onTogglePaperGroup,
    onToggleBankGrade,
    onClearBankGrades,
}: SourceSectionProps) {
    const { t, language } = useLanguage();
    const activeGroups = paperGroups.filter((group) => group.isActive);
    return (
        <>
            <div className="space-y-2">
                <Label>{t.exam.sourceTypeLabel}</Label>
                <div className="grid grid-cols-3 gap-1 rounded-md bg-muted p-1 sm:max-w-md">
                    {SOURCES.map((value) => (
                        <button
                            key={value}
                            type="button"
                            onClick={() => onUpdatePreferences(
                                value === "practice-questions"
                                    ? { source: value, mode: "original" }
                                    : { source: value }
                            )}
                            className={`rounded px-2 py-1.5 text-sm transition-colors ${source === value ? "bg-background shadow-sm font-medium" : "text-muted-foreground"}`}
                        >
                            {t.exam.sources[value]}
                        </button>
                    ))}
                </div>
                <p className="text-xs text-muted-foreground">{t.exam.sourceHints[source]}</p>
            </div>

            {source === "question-bank" && availableBankGrades.length > 0 && (
                <div className="space-y-2" data-testid="exam-bank-grades">
                    <Label>{t.exam.bankGrades}</Label>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            onClick={onClearBankGrades}
                            className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                                bankGrades.length === 0
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-input bg-background hover:bg-muted"
                            }`}
                        >
                            {t.exam.allGrades}
                        </button>
                        {availableBankGrades.map((grade) => (
                            <button
                                key={grade}
                                type="button"
                                onClick={() => onToggleBankGrade(grade)}
                                className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                                    bankGrades.includes(grade)
                                        ? "border-primary bg-primary text-primary-foreground"
                                        : "border-input bg-background hover:bg-muted"
                                }`}
                            >
                                {gradeNumberLabel(grade, language)}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <div className="space-y-2">
                <Label>{t.exam.tags}</Label>
                <TagInput value={tagNames} onChange={onTagNamesChange} placeholder={t.exam.tagsPlaceholder} />
            </div>

            {source === "error-items" && !groupsLoading && activeGroups.length > 0 && (
                <div className="space-y-2">
                    <Label>{t.filter.paperLevel}</Label>
                    <div className="flex flex-wrap gap-2">
                        {activeGroups.map((group) => (
                            <button
                                key={group.id}
                                type="button"
                                onClick={() => onTogglePaperGroup(group.id)}
                                className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                                    paperLevelIds.includes(group.id)
                                        ? "border-primary bg-primary text-primary-foreground"
                                        : "border-input bg-background hover:bg-muted"
                                }`}
                            >
                                {group.name}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </>
    );
}
