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
import { usePaperGroups } from "@/lib/hooks/use-paper-groups";
import { useQuestionTypes } from "@/lib/hooks/use-question-types";
import { useStoredValue } from "@/lib/hooks/use-stored-choice";
import { QUESTION_TYPES, QUESTION_TYPE_NAMES_EN, QUESTION_TYPE_NAMES_ZH, NO_QUESTION_TYPE } from "@/lib/question/question-type";
import { buildQuestionTypeOptions } from "@/lib/question/custom-question-type";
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
}

/** 组卷表单的状态与提交逻辑：加载错题本、卷别与题型，维护本机偏好并创建试卷 */
export function useExamCreateForm({ onClose }: UseExamCreateFormOptions = {}) {
    const { t, language } = useLanguage();
    const router = useRouter();
    const [notebooks, setNotebooks] = useState<Notebook[]>([]);
    const [subjectIds, setSubjectIds] = useState<string[]>([]);
    const [tagNames, setTagNames] = useState<string[]>([]);
    const [paperLevelIds, setPaperLevelIds] = useState<string[]>([]);
    const [questionTypes, setQuestionTypes] = useState<string[]>([]);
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
        apiClient.get<Notebook[]>("/api/notebooks")
            .then((data) => {
                setNotebooks(data);
                if (data.length === 1) setSubjectIds([data[0].id]);
            })
            .catch(() => setNotebooks([]));
    }, []);

    const toggleNotebook = (id: string) => {
        setSubjectIds((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));
    };

    const toggleAllNotebooks = () => {
        setSubjectIds(subjectIds.length === notebooks.length ? [] : notebooks.map((notebook) => notebook.id));
    };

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
