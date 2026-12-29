"use client";

import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PrintQuestionText } from "@/components/print-preview/print-question-text";
import { QuestionFigure } from "@/components/question-figure";
import { useLanguage } from "@/contexts/LanguageContext";
import { resolveQuestionAnswerSpacePx } from "@/lib/exam/exam-answer-space";

export interface PracticePrintableQuestion {
    questionText: string;
    answerText: string;
    analysis: string;
    figureSvg?: string | null;
}

interface PracticePrintSheetProps {
    question: PracticePrintableQuestion;
    difficulty?: string | null;
    subjectName?: string | null;
    generatedAt?: string | null;
    showAnswer: boolean;
}

/** 仅在打印时呈现的干净单题版面：隐藏交互控件，按 A4 纸张输出题干、配图与答题留白（或参考答案） */
export function PracticePrintSheet({
    question,
    difficulty,
    subjectName,
    generatedAt,
    showAnswer,
}: PracticePrintSheetProps) {
    const { t, language } = useLanguage();
    const difficultyLabel = difficulty
        ? t.practice.difficulty[difficulty as keyof typeof t.practice.difficulty] ?? difficulty
        : null;
    const answerSpacePx = showAnswer
        ? 0
        : resolveQuestionAnswerSpacePx("auto", question.questionText || "", undefined, question.answerText);

    return (
        <article
            translate="no"
            className="notranslate hidden print:block text-black"
            data-testid="practice-print-sheet"
        >
            <header className="mb-5 border-b border-black/20 pb-3">
                <h1 className="text-xl font-bold">{t.practice.printSheetTitle || t.practice.title}</h1>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
                    {subjectName && <span>{subjectName}</span>}
                    {difficultyLabel && <span>{difficultyLabel}</span>}
                    {generatedAt && (
                        <span>
                            {new Date(generatedAt).toLocaleString(language === "zh" ? "zh-CN" : "en-US")}
                        </span>
                    )}
                </div>
            </header>

            <section className="mb-4">
                <PrintQuestionText content={question.questionText} />
                {question.figureSvg && <QuestionFigure svg={question.figureSvg} />}
            </section>

            {showAnswer ? (
                <section className="mt-6 space-y-4 border-t border-black/20 pt-4">
                    <div>
                        <h2 className="mb-1.5 text-base font-semibold">{t.practice.correctAnswer}</h2>
                        <MarkdownRenderer content={question.answerText} />
                    </div>
                    {question.analysis.trim() && (
                        <div>
                            <h2 className="mb-1.5 text-base font-semibold">{t.practice.detailedAnalysis}</h2>
                            <MarkdownRenderer content={question.analysis} />
                        </div>
                    )}
                </section>
            ) : (
                <div
                    className="print-answer-space"
                    style={{ minHeight: `${answerSpacePx}px` }}
                    data-testid="practice-print-answer-space"
                />
            )}
        </article>
    );
}
