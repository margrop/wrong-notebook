"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "@/lib/feedback";
import { MAX_SUB_QUESTIONS, parseSubQuestions, serializeSubQuestions } from "@/lib/question/sub-questions";
import type { SubQuestion } from "@/lib/question/sub-questions";
import type { ErrorItemDetail } from "./types";
import { EditButton, SaveCancelButtons, SectionHeader } from "./edit-controls";

interface SubQuestionsCardProps {
    item: ErrorItemDetail;
    /** 保存字段到服务端并合并到页面状态，失败时抛出 */
    saveFields: (fields: Partial<ErrorItemDetail>) => Promise<void>;
    /** 共享只读成员：隐藏编辑小问入口 */
    readOnly?: boolean;
}

/** 多小问题目的分区展示与人工修正：整题题干、原图与来源仍显示在上方题目卡片 */
export function SubQuestionsCard({ item, saveFields, readOnly = false }: SubQuestionsCardProps) {
    const { t } = useLanguage();
    const questions = parseSubQuestions(item.subQuestions);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState<SubQuestion[]>(questions);
    const [saving, setSaving] = useState(false);

    if (questions.length === 0 && !editing) return null;

    const startEditing = () => {
        setDraft(parseSubQuestions(item.subQuestions));
        setEditing(true);
    };

    const updateDraft = (position: number, field: "stem" | "answer", value: string) => {
        setDraft((current) => current.map((question, index) => (
            index === position ? { ...question, [field]: value } : question
        )));
    };

    const addQuestion = () => {
        if (draft.length >= MAX_SUB_QUESTIONS) return;
        setDraft((current) => [...current, { index: current.length + 1, stem: "", answer: "" }]);
    };

    const removeQuestion = (position: number) => {
        setDraft((current) => current.filter((_, index) => index !== position));
    };

    const save = async () => {
        setSaving(true);
        try {
            await saveFields({ subQuestions: serializeSubQuestions(draft) });
            setEditing(false);
        } catch {
            toast.error(t.detail.subQuestions.saveFailed);
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <Card>
                <CardHeader>
                    <SectionHeader
                        title={<CardTitle>{t.detail.subQuestions.title}</CardTitle>}
                        actions={!readOnly && !editing && <EditButton onClick={startEditing} ariaLabel={t.detail.subQuestions.edit} />}
                    />
                </CardHeader>
                <CardContent className="space-y-5">
                    {questions.map((question) => (
                        <section key={question.index} className="space-y-2 border-b pb-4 last:border-0 last:pb-0">
                            <h3 className="text-sm font-semibold text-muted-foreground">
                                {t.detail.subQuestions.item.replace("{index}", String(question.index))}
                            </h3>
                            <MarkdownRenderer content={question.stem} />
                            {question.answer && (
                                <div className="space-y-1">
                                    <div className="text-sm font-medium text-primary">{t.detail.subQuestions.answer}</div>
                                    <MarkdownRenderer content={question.answer} />
                                </div>
                            )}
                            {(question.tags?.length || question.auxTags?.length) && (
                                <div className="space-y-1">
                                    <div className="text-xs font-medium text-muted-foreground">{t.detail.subQuestions.tags}</div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {(question.tags ?? []).map((tag) => <Badge key={`core-${tag}`} variant="secondary">{tag}</Badge>)}
                                        {(question.auxTags ?? []).map((tag) => <Badge key={`aux-${tag}`} variant="outline">{tag}</Badge>)}
                                    </div>
                                </div>
                            )}
                        </section>
                    ))}
                </CardContent>
            </Card>

            <Dialog open={editing} onOpenChange={(open) => { if (!open) setEditing(false); }}>
                <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>{t.detail.subQuestions.editTitle}</DialogTitle>
                    </DialogHeader>
                    <div className="space-y-4">
                        {draft.map((question, position) => (
                            <div key={position} className="space-y-2 rounded-lg border p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-semibold">
                                        {t.detail.subQuestions.item.replace("{index}", String(position + 1))}
                                    </span>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => removeQuestion(position)}
                                        aria-label={t.detail.subQuestions.remove}
                                        className="text-muted-foreground hover:text-destructive"
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </div>
                                <Textarea
                                    value={question.stem}
                                    onChange={(event) => updateDraft(position, "stem", event.target.value)}
                                    placeholder={t.detail.subQuestions.stemPlaceholder}
                                    rows={3}
                                    className="font-mono text-base md:text-sm"
                                />
                                <Textarea
                                    value={question.answer}
                                    onChange={(event) => updateDraft(position, "answer", event.target.value)}
                                    placeholder={t.detail.subQuestions.answerPlaceholder}
                                    rows={2}
                                    className="font-mono text-base md:text-sm"
                                />
                            </div>
                        ))}
                        <Button variant="outline" size="sm" onClick={addQuestion} disabled={draft.length >= MAX_SUB_QUESTIONS}>
                            <Plus className="h-4 w-4 mr-1" />
                            {t.detail.subQuestions.add}
                        </Button>
                        <SaveCancelButtons onSave={() => void save()} onCancel={() => setEditing(false)} disabled={saving}>
                            {saving && <span className="text-sm text-muted-foreground">{t.detail.subQuestions.saving}</span>}
                        </SaveCancelButtons>
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
