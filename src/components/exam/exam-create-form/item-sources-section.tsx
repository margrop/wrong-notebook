"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { NO_ITEM_SOURCE } from "@/lib/exam/exam-types";

export interface ExamItemSourceOption {
    source: string;
    count: number;
}

interface ItemSourcesSectionProps {
    hasSelectedNotebooks: boolean;
    availableSources: ExamItemSourceOption[];
    unsetCount: number;
    selectedSources: string[];
    loading: boolean;
    onToggle: (source: string) => void;
    onClear: () => void;
}

const SOURCE_SEARCH_THRESHOLD = 8;

/** 题目来源（ErrorItem.source / BankQuestion.source）多选过滤，含「未设置」与多来源搜索 */
export function ItemSourcesSection({
    hasSelectedNotebooks,
    availableSources,
    unsetCount,
    selectedSources,
    loading,
    onToggle,
    onClear,
}: ItemSourcesSectionProps) {
    const { t } = useLanguage();
    const [query, setQuery] = useState("");

    const visibleSources = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return availableSources;
        return availableSources.filter(
            (item) => selectedSources.includes(item.source) || item.source.toLowerCase().includes(needle)
        );
    }, [availableSources, query, selectedSources]);

    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between">
                <Label>{t.exam.itemSourceLabel}</Label>
                {selectedSources.length > 0 && (
                    <button
                        type="button"
                        className="text-xs text-primary hover:underline"
                        onClick={onClear}
                    >
                        {t.exam.itemSourcesClear}
                    </button>
                )}
            </div>

            {!hasSelectedNotebooks ? (
                <p className="text-xs text-muted-foreground">{t.exam.itemSourcesSelectNotebook}</p>
            ) : loading ? (
                <p className="text-xs text-muted-foreground">{t.common.loading}</p>
            ) : availableSources.length === 0 && unsetCount === 0 ? (
                <p className="text-xs text-muted-foreground">{t.exam.itemSourcesNoQuestions}</p>
            ) : (
                <>
                    {availableSources.length > SOURCE_SEARCH_THRESHOLD && (
                        <Input
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder={t.exam.itemSourcesSearchPlaceholder}
                            className="h-8 text-sm"
                        />
                    )}
                    <div
                        className={`flex flex-wrap gap-2 ${
                            availableSources.length > SOURCE_SEARCH_THRESHOLD ? "max-h-40 overflow-y-auto pr-1" : ""
                        }`}
                    >
                        {visibleSources.map((item) => {
                            const selected = selectedSources.includes(item.source);
                            return (
                                <button
                                    key={item.source}
                                    type="button"
                                    onClick={() => onToggle(item.source)}
                                    className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                                        selected
                                            ? "border-primary bg-primary text-primary-foreground"
                                            : "border-input bg-background hover:bg-muted"
                                    }`}
                                >
                                    <span>{item.source}</span>
                                    <span className="ml-1 text-xs opacity-70">({item.count})</span>
                                </button>
                            );
                        })}
                        {(unsetCount > 0 || selectedSources.includes(NO_ITEM_SOURCE)) && (
                            <button
                                type="button"
                                onClick={() => onToggle(NO_ITEM_SOURCE)}
                                className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                                    selectedSources.includes(NO_ITEM_SOURCE)
                                        ? "border-primary bg-primary text-primary-foreground"
                                        : "border-input bg-background hover:bg-muted"
                                }`}
                            >
                                <span>{t.questionType.notSet}</span>
                                {unsetCount > 0 && <span className="ml-1 text-xs opacity-70">({unsetCount})</span>}
                            </button>
                        )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                        {availableSources.length === 0 ? t.exam.itemSourcesEmpty : t.exam.itemSourcesHint}
                    </p>
                </>
            )}
        </div>
    );
}
