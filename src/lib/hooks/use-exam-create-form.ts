"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import {
    EXAM_FORM_PREFERENCES_STORAGE_KEY,
    parseExamFormPreferences,
    serializeExamFormPreferences,
} from "@/lib/exam/exam-form-preferences";
import { splitQuestionIdInput } from "@/lib/exam/exam-question-ids";
import { NO_ITEM_SOURCE } from "@/lib/exam/exam-types";
import { usePaperGroups } from "@/lib/hooks/use-paper-groups";
import { useQuestionTypes } from "@/lib/hooks/use-question-types";
import { useStoredValue } from "@/lib/hooks/use-stored-choice";
import { QUESTION_TYPES, QUESTION_TYPE_NAMES_EN, QUESTION_TYPE_NAMES_ZH, NO_QUESTION_TYPE } from "@/lib/question/question-type";
import { buildQuestionTypeOptions } from "@/lib/question/custom-question-type";
import type { ExamItemSourceOption } from "@/components/exam/exam-create-form/item-sources-section";
import type { ExamFormPreferences } from "@/lib/exam/exam-form-preferences";
import type { QuestionTypeOption } from "@/lib/question/custom-question-type";
import type { Notebook } from "@/types/api";

interface CreateExamResponse {
    id: string;
    title: string;
    requestedCount: number;
    questionCount: number;
    papers?: { id: string; title: string; questionCount: number }[];
    warning?: string;
    error?: string;
}

export interface UseExamCreateFormOptions {
    /** 创建成功后关闭外层抽屉 */
    onClose?: () => void;
    /** 指定时锁定当前错题本，不再拉取全部错题本列表 */
    fixedSubjectId?: string;
}

/** 组卷表单的状态与提交逻辑：加载错题本、卷别与题型，维护本机偏好并创建试卷 */
export function useExamCreateForm({ onClose, fixedSubjectId }: UseExamCreateFormOptions = {}) {
    const { t, language } = useLanguage();
    const router = useRouter();
    const [notebooks, setNotebooks] = useState<Notebook[]>([]);
    const [selectedSubjectIds, setSubjectIds] = useState<string[]>([]);
    const subjectIds = useMemo(() => (fixedSubjectId ? [fixedSubjectId] : selectedSubjectIds), [fixedSubjectId, selectedSubjectIds]);
    const [tagNames, setTagNames] = useState<string[]>([]);
    const [paperLevelIds, setPaperLevelIds] = useState<string[]>([]);
    const [questionTypes, setQuestionTypes] = useState<string[]>([]);
    const [itemSources, setItemSources] = useState<string[]>([]);
    const [sourceData, setSourceData] = useState<{
        key: string | null;
        items: ExamItemSourceOption[];
        unsetCount: number;
    }>({ key: null, items: [], unsetCount: 0 });
    // 出题方式、范围、题数、难度、抽题规则记住上次的选择
    const [preferences, savePreferences] = useStoredValue(EXAM_FORM_PREFERENCES_STORAGE_KEY, parseExamFormPreferences, serializeExamFormPreferences);
    const { source, scope, pickRule, count, difficulty, mode, lastResult, balanceByTag } = preferences;
    const updatePreferences = (patch: Partial<ExamFormPreferences>) => savePreferences({ ...preferences, ...patch });
    const [title, setTitle] = useState("");
    const [questionIdsText, setQuestionIdsText] = useState("");
    const [parallel, setParallel] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const { groups: paperGroups, loading: groupsLoading } = usePaperGroups();

    useEffect(() => {
        if (fixedSubjectId) return;
        apiClient.get<Notebook[]>("/api/notebooks")
            .then((data) => {
                setNotebooks(data);
                if (data.length === 1) setSubjectIds([data[0].id]);
            })
            .catch(() => setNotebooks([]));
    }, [fixedSubjectId]);

    const sourceRequestKey = useMemo(
        () => (subjectIds.length > 0 ? `${source}:${[...subjectIds].sort().join(",")}` : null),
        [source, subjectIds],
    );
    const itemSourcesLoading = sourceRequestKey !== null && sourceData.key !== sourceRequestKey;
    const availableItemSources = useMemo(
        () => (sourceRequestKey && sourceData.key === sourceRequestKey ? sourceData.items : []),
        [sourceData, sourceRequestKey],
    );
    const unsetItemSourceCount = sourceRequestKey && sourceData.key === sourceRequestKey ? sourceData.unsetCount : 0;

    useEffect(() => {
        if (!sourceRequestKey) return;
        let cancelled = false;
        const params = new URLSearchParams({
            subjectIds: subjectIds.join(","),
            source,
        });
        apiClient.get<{ items: ExamItemSourceOption[]; unsetCount: number }>(`/api/exams/sources?${params.toString()}`)
            .then((data) => {
                if (cancelled) return;
                const items = Array.isArray(data.items) ? data.items : [];
                const unsetCount = typeof data.unsetCount === "number" ? data.unsetCount : 0;
                setSourceData({ key: sourceRequestKey, items, unsetCount });
                const validSet = new Set(items.map((item) => item.source));
                setItemSources((prev) => prev.filter((value) => (
                    value === NO_ITEM_SOURCE ? unsetCount > 0 : validSet.has(value)
                )));
            })
            .catch(() => {
                if (cancelled) return;
                setSourceData({ key: sourceRequestKey, items: [], unsetCount: 0 });
            });
        return () => { cancelled = true; };
    }, [source, sourceRequestKey, subjectIds]);

    const toggleNotebook = (id: string) => {
        setSubjectIds((prev) => {
            const next = prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id];
            if (next.length === 0) setItemSources([]);
            return next;
        });
    };

    const toggleAllNotebooks = () => {
        if (subjectIds.length === notebooks.length) {
            setSubjectIds([]);
            setItemSources([]);
        } else {
            setSubjectIds(notebooks.map((notebook) => notebook.id));
        }
    };

    const toggleItemSource = (value: string) => {
        setItemSources((prev) => (prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]));
    };

    const clearItemSources = () => setItemSources([]);

    const togglePaperGroup = (id: string) => {
        setPaperLevelIds((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));
    };

    const { types: customTypes } = useQuestionTypes();
    const typeOptions = useMemo<QuestionTypeOption[]>(
        () => buildQuestionTypeOptions(
            customTypes,
            language,
            QUESTION_TYPES,
            language === "zh" ? QUESTION_TYPE_NAMES_ZH : QUESTION_TYPE_NAMES_EN,
        ),
        [customTypes, language],
    );

    const toggleQuestionType = (type: string) => {
        setQuestionTypes((prev) => (prev.includes(type) ? prev.filter((value) => value !== type) : [...prev, type]));
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (subjectIds.length === 0) {
            setError(t.exam.noNotebook);
            return;
        }
        setSubmitting(true);
        setError(null);
        setNotice(null);
        try {
            const questionIds = splitQuestionIdInput(questionIdsText);
            const paper = await apiClient.post<CreateExamResponse>("/api/exams", {
                subjectIds,
                source,
                questionIds: questionIds.length > 0 && source === "error-items" ? questionIds : undefined,
                tagNames,
                paperLevelIds: paperLevelIds.length > 0 ? paperLevelIds : undefined,
                questionTypes: questionTypes.length > 0
                    ? questionTypes.map((value) => (value === NO_QUESTION_TYPE ? "none" : value))
                    : undefined,
                itemSources: itemSources.length > 0 ? itemSources : undefined,
                scope,
                pickRule,
                count,
                lastResult,
                balanceByTag,
                difficulty: mode === "original" ? undefined : difficulty,
                mode,
                title: title.trim() || undefined,
                language,
                parallel: parallel || undefined,
            });
            if (paper.papers && paper.papers.length > 1) {
                // A/B 卷都创建成功，提示 B 卷已生成
                setNotice(t.exam.parallelCreated);
            } else if (paper.warning === "PARALLEL_NOT_ENOUGH") {
                // 源题不足，只创建了 A 卷
                setNotice(t.exam.parallelNotEnough);
            } else if (paper.error === "PARALLEL_B_QUOTA_EXCEEDED") {
                // 第二卷 AI 额度不足
                setNotice(t.exam.parallelQuotaExceeded);
            }
            onClose?.();
            router.push(`/exams/${paper.id}`);
        } catch (err) {
            const apiError = err as { data?: { message?: string } }; // apiClient 抛出的错误对象可能带 data.message
            const message = apiError?.data?.message;
            setError(message === "NO_SOURCE_ITEMS"
                ? (source === "question-bank" ? t.exam.noBankSource : t.exam.noSource)
                : t.common.messages?.saveFailed || "Failed");
            setSubmitting(false);
        }
    };

    return {
        notebooks,
        subjectIds,
        tagNames,
        paperLevelIds,
        questionTypes,
        itemSources,
        availableItemSources,
        unsetItemSourceCount,
        itemSourcesLoading,
        title,
        questionIdsText,
        parallel,
        submitting,
        error,
        notice,
        source,
        scope,
        pickRule,
        count,
        difficulty,
        mode,
        lastResult,
        balanceByTag,
        updatePreferences,
        toggleNotebook,
        toggleAllNotebooks,
        togglePaperGroup,
        toggleQuestionType,
        toggleItemSource,
        clearItemSources,
        setTagNames,
        setQuestionIdsText,
        setParallel,
        setTitle,
        paperGroups,
        groupsLoading,
        typeOptions,
        handleSubmit,
    };
}
