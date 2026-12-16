"use client";

/**
 * 自定义题型管理：在内置题型之外新增、改名、设置适用科目、填写提示词说明、停用或删除。
 * 说明会进入识别/重解/重标注提示词；通用题型在所有科目中显示，指定科目的题型仅在该科目下显示。
 */

import { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { useQuestionTypes } from "@/lib/hooks/use-question-types";
import { NOTEBOOK_SUBJECTS, SUBJECT_DISPLAY_NAMES, isNotebookSubject } from "@/lib/notebook-scope";
import type { CustomQuestionTypeInfo } from "@/lib/question/custom-question-type";

interface EditorDraft {
    nameZh: string;
    nameEn: string;
    subjectKey: string;
    instructions: string;
}

const EMPTY_DRAFT: EditorDraft = { nameZh: "", nameEn: "", subjectKey: "", instructions: "" };

/** 题型管理：列表 + 新增/编辑表单 */
export function QuestionTypeSettings() {
    const { t, language } = useLanguage();
    const { types, loading, refresh } = useQuestionTypes();
    const [adding, setAdding] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);

    const [draft, setDraft] = useState<EditorDraft>(EMPTY_DRAFT);
    const [saving, setSaving] = useState(false);

    const labels = t.settings?.questionTypes;
    const subjectLabels = (t.tags as { subjects?: Record<string, string> } | undefined)?.subjects;

    const subjectDisplayName = (subjectKey: string | null | undefined): string => {
        if (!subjectKey || !isNotebookSubject(subjectKey)) {
            return labels?.subjectBadgeAll || (language === "zh" ? "通用" : "General");
        }
        return subjectLabels?.[subjectKey] || (language === "zh" ? SUBJECT_DISPLAY_NAMES[subjectKey] : subjectKey);
    };

    const startEdit = (type: CustomQuestionTypeInfo) => {
        setEditingId(type.id);
        setDraft({
            nameZh: type.nameZh,
            nameEn: type.nameEn ?? "",
            subjectKey: type.subjectKey ?? "",
            instructions: type.instructions ?? "",
        });
    };

    const reset = () => {
        setEditingId(null);
        setDraft(EMPTY_DRAFT);
    };

    const saveNew = async () => {
        const nameZh = draft.nameZh.trim();
        if (!nameZh) return;
        setSaving(true);
        try {
            await apiClient.post("/api/question-types", {
                nameZh,
                nameEn: draft.nameEn.trim() || null,
                subjectKey: draft.subjectKey || null,
                instructions: draft.instructions.trim() || null,
            });
            toast.success(labels?.saved || "Saved");
            setDraft(EMPTY_DRAFT);
            setAdding(false);
            await refresh();
        } catch (error) {
            frontendLogger.error('[QuestionTypeSettings]', 'Failed to add question type', { error });
            toast.error(labels?.duplicate || t.common?.messages?.saveFailed || "Failed to save");
        } finally {
            setSaving(false);
        }
    };

    const saveEdit = async (type: CustomQuestionTypeInfo) => {
        const nameZh = draft.nameZh.trim();
        if (!nameZh) return;
        setSaving(true);
        try {
            await apiClient.patch(`/api/question-types/${type.id}`, {
                nameZh,
                nameEn: draft.nameEn.trim() || null,
                subjectKey: draft.subjectKey || null,
                instructions: draft.instructions.trim() || null,
            });
            toast.success(labels?.saved || "Saved");
            reset();
            await refresh();
        } catch (error) {
            frontendLogger.error('[QuestionTypeSettings]', 'Failed to update question type', { error });
            toast.error(labels?.duplicate || t.common?.messages?.saveFailed || "Failed to save");
        } finally {
            setSaving(false);
        }
    };

    const toggleActive = async (type: CustomQuestionTypeInfo) => {
        try {
            await apiClient.patch(`/api/question-types/${type.id}`, { isActive: !type.isActive });
            await refresh();
        } catch (error) {
            frontendLogger.error('[QuestionTypeSettings]', 'Failed to toggle question type', { error });
            toast.error(t.common?.messages?.saveFailed || "Failed to save");
        }
    };

    const remove = async (type: CustomQuestionTypeInfo) => {
        const message = (labels?.deleteConfirm || "Delete custom question type \"{name}\"? Existing questions keep the key.")
            .replace("{name}", type.nameZh);
        if (!(await confirmDialog(message, { destructive: true }))) return;
        try {
            await apiClient.delete(`/api/question-types/${type.id}`);
            toast.success(t.common?.messages?.deleteSuccess || "Deleted");
            await refresh();
        } catch (error) {
            frontendLogger.error('[QuestionTypeSettings]', 'Failed to delete question type', { error });
            toast.error(t.common?.messages?.deleteFailed || "Delete failed");
        }
    };

    const renderSubjectSelect = (id: string) => (
        <div className="flex items-center gap-2">
            <label htmlFor={id} className="text-xs text-muted-foreground whitespace-nowrap">
                {labels?.subjectLabel || "Subject"}
            </label>
            <select
                id={id}
                value={draft.subjectKey}
                onChange={(event) => setDraft({ ...draft, subjectKey: event.target.value })}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
                <option value="">{labels?.subjectAll || "General (All subjects)"}</option>
                {NOTEBOOK_SUBJECTS.map((key) => (
                    <option key={key} value={key}>
                        {subjectLabels?.[key] || (language === "zh" ? SUBJECT_DISPLAY_NAMES[key] : key)}
                    </option>
                ))}
            </select>
        </div>
    );

    return (
        <Card>
            <CardHeader>
                <CardTitle>{labels?.title || "Custom Question Types"}</CardTitle>
                <p className="text-sm text-muted-foreground">{labels?.desc || "Add question types beyond the built-in list, such as English 7-choose-5 or Chinese picture writing. The description is passed to AI during recognition, reanswer and retagging."}</p>
            </CardHeader>
            <CardContent className="space-y-3">
                {loading ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t.common?.loading || "Loading..."}</div>
                ) : types.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{labels?.empty || "No custom question types yet."}</p>
                ) : (
                    <div className="space-y-2">
                        {types.map((type) => (
                            <div key={type.id} className="rounded-md border p-3 space-y-2">
                                {editingId === type.id ? (
                                    <div className="space-y-2">
                                        <Input value={draft.nameZh} onChange={(event) => setDraft({ ...draft, nameZh: event.target.value })} placeholder={labels?.nameZh || "Chinese name"} maxLength={30} />
                                        <Input value={draft.nameEn} onChange={(event) => setDraft({ ...draft, nameEn: event.target.value })} placeholder={labels?.nameEn || "English name (optional)"} maxLength={60} />
                                        {renderSubjectSelect(`edit-subject-${type.id}`)}
                                        <Textarea value={draft.instructions} onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} placeholder={labels?.instructionsPlaceholder || "How AI should recognize and explain this type"} maxLength={2000} rows={3} />
                                        <div className="flex gap-2">
                                            <Button size="sm" onClick={() => saveEdit(type)} disabled={saving}>{labels?.save || "Save"}</Button>
                                            <Button size="sm" variant="ghost" onClick={reset}>{labels?.cancel || "Cancel"}</Button>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        <div className="flex items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="font-medium">{type.nameZh}</span>
                                                {type.nameEn ? <span className="text-sm text-muted-foreground">{type.nameEn}</span> : null}
                                                <Badge variant="secondary">{subjectDisplayName(type.subjectKey)}</Badge>
                                                <Badge variant="outline">{type.key}</Badge>
                                                {!type.isActive ? <Badge variant="outline">{labels?.inactive || "Inactive"}</Badge> : null}
                                            </div>
                                            <div className="flex gap-1">
                                                <Button size="sm" variant="ghost" onClick={() => startEdit(type)}>{labels?.edit || "Edit"}</Button>
                                                <Button size="sm" variant="ghost" onClick={() => toggleActive(type)}>{type.isActive ? labels?.deactivate || "Disable" : labels?.activate || "Enable"}</Button>
                                                <Button size="sm" variant="ghost" onClick={() => remove(type)} aria-label={labels?.delete || "Delete"}><Trash2 className="h-4 w-4" /></Button>
                                            </div>
                                        </div>
                                        {type.instructions ? <p className="text-xs text-muted-foreground whitespace-pre-wrap">{type.instructions}</p> : null}
                                    </>
                                )}
                            </div>
                        ))}
                    </div>
                )}

                {adding ? (
                    <div className="space-y-2 rounded-md border p-3">
                        <Input value={draft.nameZh} onChange={(event) => setDraft({ ...draft, nameZh: event.target.value })} placeholder={labels?.nameZh || "Chinese name"} maxLength={30} />
                        <Input value={draft.nameEn} onChange={(event) => setDraft({ ...draft, nameEn: event.target.value })} placeholder={labels?.nameEn || "English name (optional)"} maxLength={60} />
                        {renderSubjectSelect("new-question-type-subject")}
                        <Textarea value={draft.instructions} onChange={(event) => setDraft({ ...draft, instructions: event.target.value })} placeholder={labels?.instructionsPlaceholder || "How AI should recognize and explain this type"} maxLength={2000} rows={3} />
                        <div className="flex gap-2">
                            <Button size="sm" onClick={saveNew} disabled={saving}>{labels?.save || "Save"}</Button>
                            <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setDraft(EMPTY_DRAFT); }}>{labels?.cancel || "Cancel"}</Button>
                        </div>
                    </div>
                ) : (
                    <Button variant="outline" className="w-full gap-2" onClick={() => { reset(); setAdding(true); }}>
                        <Plus className="h-4 w-4" />{labels?.add || "Add question type"}
                    </Button>
                )}
            </CardContent>
        </Card>
    );
}
