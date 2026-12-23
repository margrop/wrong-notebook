"use client";

import { Loader2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExamModeToggle } from "@/components/exam/exam-mode-toggle";
import { ItemSourcesSection } from "@/components/exam/exam-create-form/item-sources-section";
import { NotebooksSection } from "@/components/exam/exam-create-form/notebooks-section";
import { QuestionIdsSection } from "@/components/exam/exam-create-form/question-ids-section";
import { QuestionTypesSection } from "@/components/exam/exam-create-form/question-types-section";
import { RangeSection } from "@/components/exam/exam-create-form/range-section";
import { SourceSection } from "@/components/exam/exam-create-form/source-section";
import { SwitchesTitleSection } from "@/components/exam/exam-create-form/switches-title-section";
import { useLanguage } from "@/contexts/LanguageContext";
import { useExamCreateForm } from "@/lib/hooks/use-exam-create-form";
import { EXAM_QUICK_PRESETS } from "@/lib/exam/exam-form-preferences";
import type { ExamQuickPresetId } from "@/lib/exam/exam-form-preferences";

interface ExamCreateFormProps {
    /** 创建成功后关闭外层抽屉 */
    onClose?: () => void;
    /** 指定时锁定当前错题本并隐藏错题本多选区 */
    fixedSubjectId?: string;
    /** 锁定错题本时的学段，用于限定真题库年级筛选项 */
    fixedSubjectStage?: string;
}

/** 新建试卷：选择错题本、范围、题量与难度 */
export function ExamCreateForm({ onClose, fixedSubjectId, fixedSubjectStage }: ExamCreateFormProps) {
    const { t } = useLanguage();
    const form = useExamCreateForm({ onClose, fixedSubjectId, fixedSubjectStage });

    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-lg">{t.exam.createTitle}</CardTitle>
            </CardHeader>
            <CardContent>
                <form onSubmit={form.handleSubmit} className="space-y-5">
                    <div className="space-y-2 rounded-lg border bg-muted/30 p-3" data-testid="exam-quick-presets">
                        <div className="text-xs font-medium text-muted-foreground">
                            {t.exam.quickPresetsTitle || "Quick templates"}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {EXAM_QUICK_PRESETS.map((preset) => {
                                const labels: Record<ExamQuickPresetId, string> = {
                                    unmastered_original: t.exam.quickPresetUnmasteredOriginal || "Unmastered (10 original)",
                                    last_wrong_original: t.exam.quickPresetLastWrongOriginal || "Last wrong (10 original)",
                                    weak_variant: t.exam.quickPresetWeakVariant || "Weak points (10 variants)",
                                };
                                return (
                                    <Button
                                        key={preset.id}
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        data-testid={`exam-preset-${preset.id}`}
                                        onClick={() => form.updatePreferences(preset.patch)}
                                    >
                                        {labels[preset.id]}
                                    </Button>
                                );
                            })}
                        </div>
                    </div>
                    {!fixedSubjectId && (
                        <NotebooksSection
                            notebooks={form.notebooks}
                            subjectIds={form.subjectIds}
                            onToggle={form.toggleNotebook}
                            onToggleAll={form.toggleAllNotebooks}
                        />
                    )}

                    <SourceSection
                        source={form.source}
                        tagNames={form.tagNames}
                        paperLevelIds={form.paperLevelIds}
                        paperGroups={form.paperGroups}
                        groupsLoading={form.groupsLoading}
                        bankGrades={form.bankGrades}
                        availableBankGrades={form.availableBankGrades}
                        onUpdatePreferences={form.updatePreferences}
                        onTagNamesChange={form.setTagNames}
                        onTogglePaperGroup={form.togglePaperGroup}
                        onToggleBankGrade={form.toggleBankGrade}
                        onClearBankGrades={form.clearBankGrades}
                    />

                    {form.source !== "practice-questions" && (
                        <>
                            <ItemSourcesSection
                                hasSelectedNotebooks={form.subjectIds.length > 0}
                                availableSources={form.availableItemSources}
                                unsetCount={form.unsetItemSourceCount}
                                selectedSources={form.itemSources}
                                loading={form.itemSourcesLoading}
                                onToggle={form.toggleItemSource}
                                onClear={form.clearItemSources}
                            />

                            <QuestionTypesSection
                                questionTypes={form.questionTypes}
                                typeOptions={form.typeOptions}
                                onToggle={form.toggleQuestionType}
                            />

                            <ExamModeToggle value={form.mode} onChange={(value) => form.updatePreferences({ mode: value })} />
                        </>
                    )}

                    <RangeSection
                        mode={form.mode}
                        source={form.source}
                        masteryStatuses={form.masteryStatuses}
                        count={form.count}
                        difficulty={form.difficulty}
                        practiceDifficulty={form.practiceDifficulty}
                        practiceStatus={form.practiceStatus}
                        onToggleMasteryStatus={form.toggleMasteryStatus}
                        onUpdatePreferences={form.updatePreferences}
                    />

                    <QuestionIdsSection
                        source={form.source}
                        questionIdsText={form.questionIdsText}
                        pickRule={form.pickRule}
                        lastResult={form.lastResult}
                        onQuestionIdsChange={form.setQuestionIdsText}
                        onUpdatePreferences={form.updatePreferences}
                    />

                    <SwitchesTitleSection
                        balanceByTag={form.balanceByTag}
                        parallel={form.parallel}
                        title={form.title}
                        onUpdatePreferences={form.updatePreferences}
                        onParallelChange={form.setParallel}
                        onTitleChange={form.setTitle}
                    />

                    {form.error && <p className="text-sm text-destructive">{form.error}</p>}
                    {form.notice && <p className="text-sm text-primary">{form.notice}</p>}

                    <div className="sticky bottom-0 z-10 -mx-4 border-t bg-card/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-card/80 sm:static sm:m-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
                        <Button type="submit" disabled={form.submitting} className="w-full sm:w-auto">
                            {form.submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Wand2 className="mr-2 h-4 w-4" />}
                            {form.submitting ? t.exam.creating : (form.mode === "original" || form.source === "practice-questions") ? t.exam.createOriginal : t.exam.generate}
                        </Button>
                    </div>
                </form>
            </CardContent>
        </Card>
    );
}
