"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PaperLevelFilter } from "@/components/error-list/paper-level-filter";
import { QuestionTypeFilter } from "@/components/error-list/question-type-filter";
import { KnowledgeFilter } from "@/components/knowledge-filter";
import { useLanguage } from "@/contexts/LanguageContext";
import type { PaperLevelFilter as PaperLevel } from "@/lib/error-list/error-list-filters";

export const DESKTOP_FILTERS_COLLAPSED_STORAGE_KEY = "error-list-filters-collapsed";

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
    /** 桌面端可折叠次级筛选栏并记住状态 */
    collapsible?: boolean;
}

function readInitialCollapsed(): boolean {
    if (typeof window === "undefined") return false;
    try {
        return window.localStorage.getItem(DESKTOP_FILTERS_COLLAPSED_STORAGE_KEY) === "true";
    } catch {
        return false;
    }
}

/** 年级/章节/知识点、卷别与题型筛选；桌面内联（支持折叠记忆）与移动端抽屉共用 */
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
    collapsible = false,
}: ErrorListFiltersPanelProps) {
    const { t } = useLanguage();
    const [collapsed, setCollapsed] = useState<boolean>(() => (collapsible ? readInitialCollapsed() : false));

    const activeCount =
        (gradeSemester ? 1 : 0) +
        (tag ? 1 : 0) +
        (paperLevel !== "ALL" ? 1 : 0) +
        questionTypes.length;

    const toggleCollapsed = () => {
        setCollapsed((prev) => {
            const next = !prev;
            try {
                window.localStorage.setItem(DESKTOP_FILTERS_COLLAPSED_STORAGE_KEY, String(next));
            } catch {
                // 忽略隐私模式等存储异常
            }
            return next;
        });
    };

    const body = (
        <div className="space-y-4">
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
                <QuestionTypeFilter value={questionTypes} onChange={onQuestionTypesChange} subjectName={subjectName} />
            </div>
        </div>
    );

    if (!collapsible) {
        return <div data-testid="error-list-filters">{body}</div>;
    }

    return (
        <div className="space-y-3" data-testid="error-list-filters">
            <div className="flex items-center gap-2">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid="toggle-desktop-filters"
                    aria-expanded={!collapsed}
                    onClick={toggleCollapsed}
                    className="h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground"
                >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>{t.notebook?.filter || "Filters"}</span>
                    {activeCount > 0 && (
                        <Badge variant="secondary" className="h-5 px-1.5 text-xs" data-testid="desktop-filters-active-count">
                            {activeCount}
                        </Badge>
                    )}
                    {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </Button>
            </div>
            {!collapsed && body}
        </div>
    );
}
