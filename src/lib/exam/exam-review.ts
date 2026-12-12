import { readReview } from "./exam-review-cache";
import type { ExamResultDraft } from "@/components/sub-question-result-editor";
import type { ExamGradingSuccess, ExamQuestionDetail, PracticeResult } from "@/types/api";

export type ReviewGrade = Omit<ExamGradingSuccess, "attemptId"> & {
    cropId: string;
    parts: { index: number; verdict: ExamGradingSuccess["verdict"]; score: number; comment: string }[];
};

export function reviewResult(percent: number, verdict: ReviewGrade["verdict"]): PracticeResult {
    if (percent === 100) return "correct";
    if (percent > 0 || verdict === "partial") return "wrong";
    return "not_attempted";
}

export function latestCrop(question: ExamQuestionDetail) {
    return question.answerCrops?.at(-1);
}

export function needsReview(question: ExamQuestionDetail, savedAt: string | null) {
    const crop = latestCrop(question);
    if (question.status !== "ready" || !question.errorItemId || !crop) return false;
    const review = readReview(crop.aiReview);
    if (review) return !review.confirmed || !question.attempts.length;
    return !question.attempts.length || !savedAt || (!!crop.createdAt && Date.parse(crop.createdAt) > Date.parse(savedAt));
}

export function makeReviewDraft(question: Pick<ExamQuestionDetail, "score" | "subQuestions">, grade: ReviewGrade): ExamResultDraft {
    const base = { cropId: grade.cropId, comment: grade.comment };
    const questions = question.subQuestions ?? [];
    if (!questions.length) return {
        ...base, result: reviewResult(grade.scorePercent, grade.verdict), score: grade.score ?? undefined,
    };
    const subResults = questions.map(({ index }) => {
        const part = grade.parts.find(item => item.index === index);
        const points = part && question.score != null ? (question.score / questions.length) * (part.score / 100) : null;
        const score = points === null ? "" : String(Math.round(points * 10) / 10);
        // 模型漏判的小问留给用户核对，不能将漏判当成空白作答。
        return { index, score, result: part ? reviewResult(part.score, part.verdict) : null,
            wrongAnswerText: "", mistakeAnalysis: part?.comment ?? "" };
    });
    return { ...base, subResults };
}
