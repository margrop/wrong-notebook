"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { KnowledgeFilterChange } from "@/components/error-list/error-list-filters-panel";
import { useLanguage } from "@/contexts/LanguageContext";
import { NO_QUESTION_TYPE } from "@/lib/question/question-type";
import { toast } from "@/lib/feedback";
import {
    countActiveFilters,
    createSavedFilterView,
    mergeSavedFilterView,
    readSavedFilterViews,
    removeSavedFilterView,
    writeSavedFilterViews,
} from "@/lib/error-list/saved-filter-views";
import type { ErrorListFilters, PaperLevelFilter as PaperLevel, TimeFilter } from "@/lib/error-list/error-list-filters";
import type { SavedFilterView } from "@/lib/error-list/saved-filter-views";
import type { MasteryStatus } from "@/lib/mastery-status";

interface UseErrorListFiltersOptions {
    subjectId?: string;
    /** 首次进入时的初始筛选（由外层从 URL 解析后传入），之后改筛选不回写 */
    initialMastery?: MasteryStatus;
    initialTag?: string;
    /** 筛选变化时回到第一页；由调用方的分页状态提供 */
    resetPage: () => void;
}

/** 界面筛选值（未设置题型用 NO_QUESTION_TYPE）转成列表请求值（"none"） */
function toRequestQuestionTypes(values: string[]): ErrorListFilters["questionTypes"] {
    return values.map((value) => value === NO_QUESTION_TYPE ? "none" : value) as ErrorListFilters["questionTypes"];
}

/** 列表请求值转回界面筛选值 */
function toUiQuestionTypes(values: ErrorListFilters["questionTypes"]): string[] {
    return values.map((value) => value === "none" ? NO_QUESTION_TYPE : value);
}

/**
 * 错题列表筛选：界面筛选状态、列表请求筛选、常用筛选视图与移动端筛选抽屉。
 */
export function useErrorListFilters({ subjectId, initialMastery, initialTag, resetPage }: UseErrorListFiltersOptions) {
    const { t } = useLanguage();
    const [search, setSearch] = useState("");
    const [masteryFilter, setMasteryFilter] = useState<"all" | MasteryStatus>(initialMastery ?? "all");
    const [timeFilter, setTimeFilter] = useState<TimeFilter>("all");
    const [gradeFilter, setGradeFilter] = useState("");
    const [chapterFilter, setChapterFilter] = useState("");
    const [paperLevelFilter, setPaperLevelFilter] = useState<PaperLevel>("all");
    const [questionTypesFilter, setQuestionTypesFilter] = useState<string[]>([]);
    const [selectedTag, setSelectedTag] = useState<string | null>(initialTag ?? null);
    const [savedViews, setSavedViews] = useState<SavedFilterView[]>([]);
    const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

    const filters: ErrorListFilters = useMemo(() => ({
        subjectId, search, mastery: masteryFilter, timeRange: timeFilter, tag: selectedTag,
        gradeSemester: gradeFilter, chapter: chapterFilter, paperLevel: paperLevelFilter,
        questionTypes: toRequestQuestionTypes(questionTypesFilter),
    }), [subjectId, search, masteryFilter, timeFilter, selectedTag, gradeFilter, chapterFilter, paperLevelFilter, questionTypesFilter]);

    const activeFilterCount = countActiveFilters(filters);

    /** 把筛选条件一次性应用到界面并回到第一页 */
    const applyFilters = useCallback((next: ErrorListFilters) => {
        setSearch(next.search);
        setMasteryFilter(next.mastery);
        setTimeFilter(next.timeRange);
        setSelectedTag(next.tag);
        setGradeFilter(next.gradeSemester);
        setChapterFilter(next.chapter);
        setPaperLevelFilter(next.paperLevel);
        setQuestionTypesFilter(toUiQuestionTypes(next.questionTypes));
        resetPage();
    }, [resetPage]);

    const handleFilterChange = useCallback(({ gradeSemester, chapter, tag }: KnowledgeFilterChange) => {
        if (gradeSemester !== undefined) setGradeFilter(gradeSemester);
        if (chapter !== undefined) setChapterFilter(chapter);
        // KnowledgeFilter 清除标签时传入 { tag: undefined }，统一转成 null
        setSelectedTag(tag === undefined ? null : tag);

        // 清除年级时一并清除章节和标签，清除章节时只清章节
        if (!gradeSemester) {
            setGradeFilter("");
            setChapterFilter("");
            setSelectedTag(null);
        } else if (!chapter) {
            setChapterFilter("");
        }
        resetPage(); // 筛选变化时重置页码
    }, [resetPage]);

    const clearFilters = useCallback(() => applyFilters({
        subjectId,
        search: "",
        mastery: "all",
        timeRange: "all",
        tag: null,
        gradeSemester: "",
        chapter: "",
        paperLevel: "all",
        questionTypes: [],
    }), [subjectId, applyFilters]);

    // 读取本机保存的常用筛选视图
    useEffect(() => {
        if (typeof window === "undefined") return;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 本地存储只能在客户端挂载后读取，避免与服务端渲染结果不一致
        setSavedViews(readSavedFilterViews(window.localStorage));
    }, []);

    const saveSavedView = (name: string) => {
        const view = createSavedFilterView(name, filters, savedViews);
        const next = mergeSavedFilterView(savedViews, view);
        setSavedViews(next);
        writeSavedFilterViews(window.localStorage, next);
        toast.success(t.notebook.savedFiltersSaved);
    };

    const deleteSavedView = (id: string) => {
        const next = removeSavedFilterView(savedViews, id);
        setSavedViews(next);
        writeSavedFilterViews(window.localStorage, next);
        toast.success(t.notebook.savedFiltersDeleted);
    };

    return {
        search,
        setSearch,
        masteryFilter,
        setMasteryFilter,
        timeFilter,
        setTimeFilter,
        gradeFilter,
        setGradeFilter,
        chapterFilter,
        setChapterFilter,
        paperLevelFilter,
        setPaperLevelFilter,
        questionTypesFilter,
        setQuestionTypesFilter,
        selectedTag,
        setSelectedTag,
        filters,
        activeFilterCount,
        applyFilters,
        handleFilterChange,
        clearFilters,
        savedViews,
        saveSavedView,
        deleteSavedView,
        mobileFiltersOpen,
        setMobileFiltersOpen,
    };
}

/** 筛选 Hook 返回的界面状态与操作 */
export interface UseErrorListFiltersResult {
    search: string;
    setSearch: (value: string) => void;
    masteryFilter: "all" | MasteryStatus;
    setMasteryFilter: (value: "all" | MasteryStatus) => void;
    timeFilter: TimeFilter;
    setTimeFilter: (value: TimeFilter) => void;
    gradeFilter: string;
    setGradeFilter: (value: string) => void;
    chapterFilter: string;
    setChapterFilter: (value: string) => void;
    paperLevelFilter: PaperLevel;
    setPaperLevelFilter: (value: PaperLevel) => void;
    questionTypesFilter: string[];
    setQuestionTypesFilter: (value: string[]) => void;
    selectedTag: string | null;
    setSelectedTag: (value: string | null) => void;
    filters: ErrorListFilters;
    activeFilterCount: number;
    applyFilters: (next: ErrorListFilters) => void;
    handleFilterChange: (change: KnowledgeFilterChange) => void;
    clearFilters: () => void;
    savedViews: SavedFilterView[];
    saveSavedView: (name: string) => void;
    deleteSavedView: (id: string) => void;
    mobileFiltersOpen: boolean;
    setMobileFiltersOpen: (value: boolean) => void;
}
