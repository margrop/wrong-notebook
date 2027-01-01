"use client";

import { useEffect, useRef, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { ExamAnswerSheet } from "@/components/exam/exam-answer-sheet";
import { ExamQuestionCard } from "@/components/exam/exam-question-card";
import { ExamScoreBar } from "@/components/exam/exam-score-bar";
import { resolveAnswerSheetStatus } from "@/lib/exam/exam-answer-sheet";
import type { AnswerSheetSection } from "@/lib/exam/exam-answer-sheet";
import { groupExamQuestions } from "@/lib/exam/exam-sections";
import type { ExamSection, ExamSectionItem } from "@/lib/exam/exam-sections";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuestionTypes } from "@/lib/hooks/use-question-types";
import type { ExamAttemptPatch } from "@/components/exam/exam-attempt-list";
import type { ExamResultDraft, SubQuestionResultDraft } from "@/components/sub-question-result-editor";
import type { ExamMode, ExamQuestionDetail, PracticeResult } from "@/types/api";
import type { FigureAlign, FigureSource } from "@/lib/figure-scale";

interface ExamDetailQuestionsProps {
    paperId: string;
    paperMode: ExamMode;
    paperDifficulty: string;
    /** 是否按题型分大题显示 */
    groupByType: boolean;
    /** 分组设置保存中，禁用开关避免连点 */
    groupByTypeSaving: boolean;
    questions: ExamQuestionDetail[];
    /** 录入模式下的待保存结果；null 表示非录入模式 */
    draft: Record<string, ExamResultDraft> | null;
    onResultChange: (questionId: string, result: PracticeResult) => void;
    onSubResultChange: (questionId: string, draft: SubQuestionResultDraft[]) => void;
    onDeleteAttempt: (attemptId: string) => void;
    onUpdateAttempt: (attemptId: string, patch: ExamAttemptPatch) => Promise<void>;
    onRegenerated: () => void;
    uniformPreview: { scale: number | null; align: FigureAlign | null };
    onSaveFigureScale: (questionId: string, figureScale: number, figureAlign: FigureAlign) => Promise<void>;
    onSaveFigureSource: (questionId: string, source: FigureSource) => Promise<void>;
    onSaveScore: (questionId: string, score: number | null) => Promise<void>;
    onSaveUniformScore: (score: number | null) => Promise<void>;
    onSaveGroupByType: (groupByType: boolean) => Promise<void>;
    /** 答案与解析初始展开（管理员视角不受限） */
    defaultShowAnswer?: boolean;
    /** 是否存在可录入结果的题目（用于桌面端右侧答题卡快捷入口） */
    canRecord?: boolean;
    /** 是否正在保存结果 */
    isSaving?: boolean;
    /** 当前已选择结果的题数 */
    selectedCount?: number;
    /** 是否满足保存条件 */
    canSave?: boolean;
    onStartRecording?: () => void;
    onSaveResults?: () => void;
    onCancelRecording?: () => void;
}

/** 大题标题行：题型名 + 题数与分值小计（未全部设分值时注明未设分值题数） */
function SectionHeader({ section }: { section: ExamSection<ExamQuestionDetail> }) {
    const { t } = useLanguage();
    const summary = section.scoreTotal !== null
        ? t.exam.sectionSummaryScored
            .replace("{count}", String(section.count))
            .replace("{total}", String(section.scoreTotal))
        : t.exam.sectionSummary.replace("{count}", String(section.count));
    return (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b pb-2 pt-4">
            <h2 className="text-base font-bold">{section.title}</h2>
            <span className="text-sm text-muted-foreground">
                {summary}
                {section.scoreTotal !== null && section.unscored > 0 && (
                    <span>{t.exam.parenthesizedUnscored.replace("{count}", String(section.unscored))}</span>
                )}
            </span>
        </div>
    );
}

/** 按题型分大题时的分组题目列表 */
function GroupedQuestions({
    paperId,
    paperMode,
    paperDifficulty,
    sections,
    draft,
    onResultChange,
    onSubResultChange,
    onDeleteAttempt,
    onUpdateAttempt,
    onRegenerated,
    uniformPreview,
    onSaveFigureScale,
    onSaveFigureSource,
    onSaveScore,
    defaultShowAnswer,
    highlightedQuestionId,
}: Omit<ExamDetailQuestionsProps, "groupByType" | "groupByTypeSaving" | "questions" | "onSaveUniformScore" | "onSaveGroupByType"> & {
    sections: ExamSection<ExamQuestionDetail>[];
    highlightedQuestionId: string | null;
}) {
    const renderQuestion = (item: ExamSectionItem<ExamQuestionDetail>) => (
        <ExamQuestionCard
            key={item.question.id}
            paperId={paperId}
            paperMode={paperMode}
            paperDifficulty={paperDifficulty}
            question={item.question}
            displayNumber={item.displayNumber}
            editingResult={draft ? draft[item.question.id] ?? null : undefined}
            onResultChange={(result) => onResultChange(item.question.id, result)}
            onSubResultChange={(value) => onSubResultChange(item.question.id, value)}
            onDeleteAttempt={onDeleteAttempt}
            onUpdateAttempt={onUpdateAttempt}
            onRegenerated={onRegenerated}
            previewFigureScale={uniformPreview.scale}
            previewFigureAlign={uniformPreview.align}
            onSaveFigureScale={onSaveFigureScale}
            onSaveFigureSource={onSaveFigureSource}
            onSaveScore={onSaveScore}
            defaultShowAnswer={defaultShowAnswer}
            highlighted={highlightedQuestionId === item.question.id}
        />
    );
    return (
        <div className="space-y-3">
            {sections.map((section) => (
                <section key={section.title} className="space-y-3">
                    <SectionHeader section={section} />
                    {section.items.map(renderQuestion)}
                </section>
            ))}
        </div>
    );
}

/** 试卷详情页的题目列表：批量分值栏、按题型分大题开关与各题卡片。 */
export function ExamDetailQuestions({
    paperId,
    paperMode,
    paperDifficulty,
    groupByType,
    groupByTypeSaving,
    questions,
    draft,
    onResultChange,
    onSubResultChange,
    onDeleteAttempt,
    onUpdateAttempt,
    onRegenerated,
    uniformPreview,
    onSaveFigureScale,
    onSaveFigureSource,
    onSaveScore,
    onSaveUniformScore,
    onSaveGroupByType,
    defaultShowAnswer,
    canRecord = false,
    isSaving = false,
    selectedCount = 0,
    canSave = false,
    onStartRecording,
    onSaveResults,
    onCancelRecording,
}: ExamDetailQuestionsProps) {
    const { t, language } = useLanguage();
    const { types: customTypes } = useQuestionTypes();
    const sections = groupByType
        ? groupExamQuestions(questions, language, customTypes)
        : null;
    const isEditing = draft !== null;
    const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);
    const [highlightedQuestionId, setHighlightedQuestionId] = useState<string | null>(null);
    const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => () => {
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    }, []);

    const handleJump = (questionId: string) => {
        setActiveQuestionId(questionId);
        setHighlightedQuestionId(questionId);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
            setHighlightedQuestionId((current) => (current === questionId ? null : current));
        }, 1800);
        const element = document.getElementById(`exam-question-${questionId}`);
        element?.scrollIntoView({ behavior: "smooth", block: "center" });
    };

    const answerSheetSections: AnswerSheetSection[] = sections
        ? sections.map((section) => ({
            title: section.title,
            items: section.items.map((item) => ({
                id: item.question.id,
                displayNumber: item.displayNumber,
                status: resolveAnswerSheetStatus(item.question, draft?.[item.question.id], isEditing),
            })),
        }))
        : [{
            title: "",
            items: questions.map((question) => ({
                id: question.id,
                displayNumber: question.order,
                status: resolveAnswerSheetStatus(question, draft?.[question.id], isEditing),
            })),
        }];

    return (
        <div className="space-y-4 lg:flex lg:items-start lg:gap-6 lg:space-y-0">
            {questions.length > 0 && (
                <div className="lg:order-2 lg:w-64 lg:shrink-0 lg:sticky lg:top-20">
                    <ExamAnswerSheet
                        sections={answerSheetSections}
                        activeQuestionId={activeQuestionId}
                        isEditing={isEditing}
                        onJump={handleJump}
                        canRecord={canRecord}
                        isSaving={isSaving}
                        selectedCount={selectedCount}
                        canSave={canSave}
                        onStartRecording={onStartRecording}
                        onSaveResults={onSaveResults}
                        onCancelRecording={onCancelRecording}
                    />
                </div>
            )}
            <div className="min-w-0 flex-1 space-y-3 lg:order-1">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <ExamScoreBar
                        scores={questions.map((question) => question.score ?? null)}
                        disabled={Boolean(draft)}
                        onSave={onSaveUniformScore}
                    />
                    <label className="flex items-center gap-2 text-sm" title={t.exam.groupByTypeHint}>
                        <Checkbox
                            checked={groupByType}
                            disabled={Boolean(draft) || groupByTypeSaving}
                            onCheckedChange={(value) => void onSaveGroupByType(value === true)}
                        />
                        {t.exam.groupByType}
                    </label>
                </div>
                {sections ? (
                    <GroupedQuestions
                        paperId={paperId}
                        paperMode={paperMode}
                        paperDifficulty={paperDifficulty}
                        sections={sections}
                        draft={draft}
                        onResultChange={onResultChange}
                        onSubResultChange={onSubResultChange}
                        onDeleteAttempt={onDeleteAttempt}
                        onUpdateAttempt={onUpdateAttempt}
                        onRegenerated={onRegenerated}
                        uniformPreview={uniformPreview}
                        onSaveFigureScale={onSaveFigureScale}
                        onSaveFigureSource={onSaveFigureSource}
                        onSaveScore={onSaveScore}
                        defaultShowAnswer={defaultShowAnswer}
                        highlightedQuestionId={highlightedQuestionId}
                    />
                ) : (
                    questions.map((question) => (
                        <ExamQuestionCard
                            key={question.id}
                            paperId={paperId}
                            paperMode={paperMode}
                            paperDifficulty={paperDifficulty}
                            question={question}
                            editingResult={draft ? draft[question.id] ?? null : undefined}
                            onResultChange={(result) => onResultChange(question.id, result)}
                            onSubResultChange={(value) => onSubResultChange(question.id, value)}
                            onDeleteAttempt={onDeleteAttempt}
                            onUpdateAttempt={onUpdateAttempt}
                            onRegenerated={onRegenerated}
                            previewFigureScale={uniformPreview.scale}
                            previewFigureAlign={uniformPreview.align}
                            onSaveFigureScale={onSaveFigureScale}
                            onSaveFigureSource={onSaveFigureSource}
                            onSaveScore={onSaveScore}
                            defaultShowAnswer={defaultShowAnswer}
                            highlighted={highlightedQuestionId === question.id}
                        />
                    ))
                )}
            </div>
        </div>
    );
}
