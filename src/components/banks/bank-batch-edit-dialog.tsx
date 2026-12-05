"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { STAGE_SUBJECTS, isNotebookStage } from "@/lib/notebook-scope";
import { QUESTION_TYPE_NAMES_EN, QUESTION_TYPE_NAMES_ZH, QUESTION_TYPES } from "@/lib/question/question-type";
import type { QuestionType } from "@/lib/question/question-type";
import type { BankQuestionBatchUpdate } from "@/lib/question-bank/types";

const FIELD_KEYS = ["grade", "semester", "subjectKey", "questionType", "difficultyStars", "source", "knowledgePoints"] as const;
type FieldKey = (typeof FIELD_KEYS)[number];

const INITIAL_ENABLED: Record<FieldKey, boolean> = {
    grade: false,
    semester: false,
    subjectKey: false,
    questionType: false,
    difficultyStars: false,
    source: false,
    knowledgePoints: false,
};

interface BankBatchEditDialogProps {
    bankId: string;
    stage: string;
    ids: string[];
    onClose: () => void;
    /** 批量更新成功后回传更新题数，由上层刷新列表并退出多选 */
    onSaved: (updated: number) => void;
}

/** 题库题目批量编辑：勾选需要统一修改的字段，未勾选的字段保持原值；空值表示清空 */
export function BankBatchEditDialog({ bankId, stage, ids, onClose, onSaved }: BankBatchEditDialogProps) {
    const { t, language } = useLanguage();
    const [enabled, setEnabled] = useState<Record<FieldKey, boolean>>(INITIAL_ENABLED);
    const [grade, setGrade] = useState("");
    const [semester, setSemester] = useState("");
    const [subjectKey, setSubjectKey] = useState("");
    const [questionType, setQuestionType] = useState("");
    const [difficultyStars, setDifficultyStars] = useState("");
    const [source, setSource] = useState("");
    const [knowledgePoints, setKnowledgePoints] = useState("");
    const [saving, setSaving] = useState(false);

    const stageSubjects = isNotebookStage(stage) ? STAGE_SUBJECTS[stage] : [];
    const questionTypeNames = language === "zh" ? QUESTION_TYPE_NAMES_ZH : QUESTION_TYPE_NAMES_EN;
    const enabledFields = FIELD_KEYS.filter((field) => enabled[field]);

    const toggle = (field: FieldKey) => {
        setEnabled((current) => ({ ...current, [field]: !current[field] }));
    };

    /** 逗号/换行分隔的知识点，去空去重 */
    const splitKnowledgePoints = (raw: string): string[] => {
        const seen = new Set<string>();
        for (const point of raw.split(/[,，\n]/)) {
            const trimmed = point.trim();
            if (trimmed) seen.add(trimmed);
        }
        return [...seen];
    };

    const handleSubmit = async () => {
        if (saving || enabledFields.length === 0) return;
        const payload: BankQuestionBatchUpdate = { ids };
        if (enabled.grade) payload.grade = grade ? Number(grade) : null;
        if (enabled.semester) payload.semester = semester === "上" || semester === "下" ? semester : null;
        if (enabled.subjectKey) payload.subjectKey = subjectKey || null;
        if (enabled.questionType) payload.questionType = questionType || null;
        if (enabled.difficultyStars) payload.difficultyStars = difficultyStars ? Number(difficultyStars) : null;
        if (enabled.source) payload.source = source.trim() || null;
        if (enabled.knowledgePoints) payload.knowledgePoints = splitKnowledgePoints(knowledgePoints);

        setSaving(true);
        try {
            const result = await apiClient.patch<{ updated: number }>(`/api/question-banks/${bankId}/questions`, payload);
            toast.success(t.banks.batchEditDialog.saved.replace("{count}", String(result.updated)));
            onSaved(result.updated);
        } catch (err) {
            frontendLogger.error('[Banks]', 'Failed to batch update bank questions', { error: err });
            toast.error(getApiErrorMessage(err) || t.banks.batchEditDialog.failed);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t.banks.batchEditDialog.title}</DialogTitle>
                    <DialogDescription>
                        {t.banks.batchEditDialog.desc.replace("{count}", String(ids.length))}
                    </DialogDescription>
                </DialogHeader>

                <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <input type="checkbox" checked={enabled.grade} onChange={() => toggle("grade")} />
                            {t.banks.batchEditDialog.grade}
                        </label>
                        <select
                            value={grade}
                            onChange={(event) => setGrade(event.target.value)}
                            disabled={!enabled.grade || saving}
                            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base md:text-sm"
                        >
                            <option value="">{t.banks.batchEditDialog.clearValue}</option>
                            {t.gradeSelection.names.map((name, index) => (
                                <option key={index + 1} value={index + 1}>{name}</option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <input type="checkbox" checked={enabled.semester} onChange={() => toggle("semester")} />
                            {t.banks.batchEditDialog.semester}
                        </label>
                        <select
                            value={semester}
                            onChange={(event) => setSemester(event.target.value)}
                            disabled={!enabled.semester || saving}
                            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base md:text-sm"
                        >
                            <option value="">{t.banks.batchEditDialog.clearValue}</option>
                            <option value="上">{t.gradeSelection.firstSemester}</option>
                            <option value="下">{t.gradeSelection.secondSemester}</option>
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <input type="checkbox" checked={enabled.subjectKey} onChange={() => toggle("subjectKey")} />
                            {t.banks.batchEditDialog.subject}
                        </label>
                        <select
                            value={subjectKey}
                            onChange={(event) => setSubjectKey(event.target.value)}
                            disabled={!enabled.subjectKey || saving}
                            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base md:text-sm"
                        >
                            <option value="">{t.banks.batchEditDialog.clearValue}</option>
                            {stageSubjects.map((key) => (
                                <option key={key} value={key}>{t.tags.subjects[key] ?? key}</option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <input type="checkbox" checked={enabled.questionType} onChange={() => toggle("questionType")} />
                            {t.banks.batchEditDialog.questionType}
                        </label>
                        <select
                            value={questionType}
                            onChange={(event) => setQuestionType(event.target.value)}
                            disabled={!enabled.questionType || saving}
                            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base md:text-sm"
                        >
                            <option value="">{t.banks.batchEditDialog.clearValue}</option>
                            {QUESTION_TYPES.map((key) => (
                                <option key={key} value={key}>{questionTypeNames[key as QuestionType] ?? key}</option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <input type="checkbox" checked={enabled.difficultyStars} onChange={() => toggle("difficultyStars")} />
                            {t.banks.batchEditDialog.difficulty}
                        </label>
                        <select
                            value={difficultyStars}
                            onChange={(event) => setDifficultyStars(event.target.value)}
                            disabled={!enabled.difficultyStars || saving}
                            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base md:text-sm"
                        >
                            <option value="">{t.banks.batchEditDialog.clearValue}</option>
                            {[1, 2, 3, 4, 5].map((value) => (
                                <option key={value} value={value}>{t.banks.batchEditDialog.difficultyValue.replace("{value}", String(value))}</option>
                            ))}
                        </select>
                    </div>

                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <input type="checkbox" checked={enabled.source} onChange={() => toggle("source")} />
                            {t.banks.batchEditDialog.source}
                        </label>
                        <Input
                            value={source}
                            onChange={(event) => setSource(event.target.value)}
                            placeholder={t.banks.batchEditDialog.sourcePlaceholder}
                            disabled={!enabled.source || saving}
                            maxLength={500}
                        />
                    </div>

                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <input type="checkbox" checked={enabled.knowledgePoints} onChange={() => toggle("knowledgePoints")} />
                            {t.banks.batchEditDialog.knowledgePoints}
                        </label>
                        <Input
                            value={knowledgePoints}
                            onChange={(event) => setKnowledgePoints(event.target.value)}
                            placeholder={t.banks.batchEditDialog.knowledgePlaceholder}
                            disabled={!enabled.knowledgePoints || saving}
                        />
                    </div>
                </div>

                {enabledFields.length === 0 && (
                    <p className="text-sm text-muted-foreground">{t.banks.batchEditDialog.noField}</p>
                )}

                <DialogFooter>
                    <Button variant="outline" onClick={onClose} disabled={saving}>{t.banks.batchEditDialog.cancel}</Button>
                    <Button onClick={() => void handleSubmit()} disabled={saving || enabledFields.length === 0}>
                        {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
                        {saving ? t.banks.batchEditDialog.saving : t.banks.batchEditDialog.apply}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
