"use client";

import { memo } from "react";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { QuestionFigure } from "@/components/question-figure";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuestionNo } from "@/contexts/QuestionNumberingContext";
import type { PrintableErrorItem } from "@/types/api";

interface PrintableAnswerSectionProps {
    items: PrintableErrorItem[];
    showAnswers: boolean;
    showAnalysis: boolean;
}

/**
 * 错题打印预览的文末答案与解析区：打印时从新页开始，按打印稿题号与正文一一对应。
 */
export const PrintableAnswerSection = memo(function PrintableAnswerSection({
    items,
    showAnswers,
    showAnalysis,
}: PrintableAnswerSectionProps) {
    const { t } = useLanguage();
    const getQuestionNo = useQuestionNo();

    const entries = items
        .map((item, index) => ({
            item,
            number: index + 1,
            hasAnswer: showAnswers && Boolean(item.answerText),
            hasAnalysis: showAnalysis && Boolean(item.analysis),
        }))
        .filter((entry) => entry.hasAnswer || entry.hasAnalysis);

    if (entries.length === 0) return null;

    return (
        <section
            data-testid="print-preview-answer-section"
            className="mt-8 border-t-2 pt-6 print:mt-0 print:border-t-0 print:pt-0 print:break-before-page"
        >
            <h2 className="mb-6 text-xl font-bold">{t.printPreview.answerSectionTitle}</h2>
            {entries.map(({ item, number, hasAnswer, hasAnalysis }) => {
                const questionNo = getQuestionNo(item);
                return (
                    <div
                        key={item.id}
                        className="mb-4 border-b pb-4 last:border-b-0 print:break-inside-avoid"
                    >
                        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 leading-7">
                            <span className="text-base font-bold">
                                {t.printPreview.questionNumber.replace("{num}", String(number))}
                            </span>
                            {questionNo && (
                                <span className="font-mono text-sm text-muted-foreground whitespace-nowrap">
                                    {t.printPreview.source.replace("{id}", questionNo)}
                                </span>
                            )}
                        </div>

                        {hasAnswer && item.answerText && (
                            <div className="mb-3">
                                <h3 className="mb-1.5 font-semibold">{t.printPreview.referenceAnswer}:</h3>
                                <MarkdownRenderer content={item.answerText} />
                            </div>
                        )}

                        {hasAnalysis && item.analysis && (
                            <div className="mb-2">
                                <h3 className="mb-1.5 font-semibold">{t.printPreview.analysis}:</h3>
                                <MarkdownRenderer content={item.analysis} />
                                {item.analysisFigureSvg && <QuestionFigure svg={item.analysisFigureSvg} />}
                            </div>
                        )}
                    </div>
                );
            })}
        </section>
    );
});
