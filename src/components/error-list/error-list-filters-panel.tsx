"use client";

import { PaperLevelFilter } from "@/components/error-list/paper-level-filter";
import { QuestionTypeFilter } from "@/components/error-list/question-type-filter";
import { KnowledgeFilter } from "@/components/knowledge-filter";
import { useLanguage } from "@/contexts/LanguageContext";
import type { PaperLevelFilter as PaperLevel } from "@/lib/error-list/error-list-filters";

export interface KnowledgeFilterChange {
    gradeSemester?: string;
    chapter?: string;
    tag?: string | null;
}

interface ErrorListFiltersPanelProps {
    gradeSemester: string;
    tag: string | null;
    paperLevel: PaperLevel;
    questionTypes: string[];
    subjectName?: string;
    tagSet: string;
    onKnowledgeChange: (change: KnowledgeFilterChange) => void;
    onPaperLevelChange: (value: PaperLevel) => void;
    onQuestionTypesChange: (value: string[]) => void;
}

/** 年级/章节/知识点、卷别与题型筛选；桌面内联与移动端抽屉共用 */
export function ErrorListFiltersPanel({
    gradeSemester,
    tag,
    paperLevel,
    questionTypes,
    subjectName,
    tagSet,
    onKnowledgeChange,
    onPaperLevelChange,
    onQuestionTypesChange,
}: ErrorListFiltersPanelProps) {
    const { t } = useLanguage();
    return (
        <div className="space-y-4" data-testid="error-list-filters">
            <div className="flex flex-col flex-wrap gap-4 items-stretch sm:flex-row sm:items-center">
                <div className="w-full sm:w-auto">
                    <KnowledgeFilter
                        gradeSemester={gradeSemester}
                        tag={tag}
                        onFilterChange={onKnowledgeChange}
                        subjectName={subjectName}
                        tagSet={tagSet}
                    />
                </div>
                <PaperLevelFilter value={paperLevel} onChange={onPaperLevelChange} />
            </div>
            <div className="space-y-2">
                <span className="text-sm text-muted-foreground">{t.questionType.label}</span>
                <QuestionTypeFilter value={questionTypes} onChange={onQuestionTypesChange} />
            </div>
        </div>
    );
}
