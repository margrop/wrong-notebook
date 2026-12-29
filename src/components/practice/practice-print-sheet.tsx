"use client";

import { useLanguage } from "@/contexts/LanguageContext";
import { resolveQuestionAnswerSpacePx } from "@/lib/exam/exam-answer-space";

interface PracticePrintHeaderProps {
    difficulty?: string | null;
    subjectName?: string | null;
    generatedAt?: string | null;
}

/** 打印时展示的简洁题头：不重复渲染题干，避免与屏幕内容产生重复 DOM 节点 */
export function PracticePrintHeader({
    difficulty,
    subjectName,
    generatedAt,
}: PracticePrintHeaderProps) {
    const { t, language } = useLanguage();
    const difficultyLabel = difficulty
        ? t.practice.difficulty[difficulty as keyof typeof t.practice.difficulty] ?? difficulty
        : null;

    return (
        <header
            translate="no"
            className="notranslate hidden print:block mb-5 border-b border-black/20 pb-3 text-black"
            data-testid="practice-print-header"
        >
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
    );
}

interface PracticePrintAnswerSpaceProps {
    questionText: string;
    answerText: string;
    showAnswer: boolean;
}

/** 未展开参考答案时，仅在打印版面中自动预留手写作答空白 */
export function PracticePrintAnswerSpace({
    questionText,
    answerText,
    showAnswer,
}: PracticePrintAnswerSpaceProps) {
    if (showAnswer) return null;
    const answerSpacePx = resolveQuestionAnswerSpacePx("auto", questionText || "", undefined, answerText);

    return (
        <div
            className="print-answer-space hidden print:block"
            style={{ minHeight: `${answerSpacePx}px` }}
            data-testid="practice-print-answer-space"
        />
    );
}
