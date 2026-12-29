"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, ArrowLeft, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PracticeResultCard } from "@/components/practice-result-card";
import { QuestionFigure } from "@/components/question-figure";
import { NotebookEntryRedirect } from "@/components/notebook/notebook-entry-redirect";
import { DifficultyPicker, DifficultySelect } from "@/components/practice/difficulty-picker";
import { GenerateButton } from "@/components/practice/generate-button";
import { PracticeSourcePicker } from "@/components/practice/source-picker";
import { PracticeFeedback } from "@/components/practice/practice-feedback";
import { PracticeQuestionActions } from "@/components/practice/practice-question-actions";
import {
    PracticePrintAnswerSpace,
    PracticePrintHeader,
} from "@/components/practice/practice-print-sheet";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";
import { usePracticeSession } from "@/lib/hooks/use-practice-session";
import { PracticeQuestionDetailView } from "@/components/practice/practice-question-detail";

export const dynamic = 'force-dynamic';

function PracticeContent() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const errorItemId = searchParams.get("id");
    const { t, language } = useLanguage();
    usePageTitle(t.practice.title);
    const session = usePracticeSession(errorItemId);
    const { question, loading } = session;

    if (!errorItemId) {
        return <div className="p-8 text-center">{t.practice.invalidRequest || "Invalid Request"}</div>;
    }

    // 有站内来源时返回上一页；从书签或新标签直达时回到原错题详情
    const goBack = () => {
        if (typeof window !== "undefined" && document.referrer.startsWith(window.location.origin)) router.back();
        else router.push(`/error-items/${errorItemId}`);
    };

    return (
        <div className="max-w-3xl mx-auto space-y-8 print:max-w-none print:space-y-0">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-4 print:hidden">
                <Button variant="ghost" onClick={goBack}>
                    <ArrowLeft className="mr-2 h-4 w-4" />
                    {t.common?.back || "Back"}
                </Button>
                <div className="flex flex-wrap items-center gap-2">
                    {question && (
                        <PracticeQuestionActions
                            question={{
                                id: errorItemId,
                                subject: null,
                                difficulty: session.generatedDifficulty || session.difficulty,
                                questionText: question.questionText,
                                answerText: question.answerText,
                                analysis: question.analysis,
                                errorItem: null,
                            }}
                        />
                    )}
                    <Button variant="ghost" size="sm" asChild>
                        <Link href={`/error-items/${errorItemId}`}>
                            <Eye className="mr-2 h-4 w-4" />
                            {t.practice.viewOriginal || t.practice.history?.viewOriginal || "View original"}
                        </Link>
                    </Button>
                </div>
            </div>
            <div className="text-center space-y-4 print:hidden">
                <h1 className="text-3xl font-bold">{t.practice.title}</h1>
                <p className="text-muted-foreground">
                    {t.practice.subtitle}
                </p>

                {session.error && (
                    <div className="relative rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-destructive" role="alert">
                        <strong className="font-bold">{t.common?.error || "Error"}: </strong>
                        <span className="block whitespace-pre-wrap"> {session.error}</span>
                    </div>
                )}

                {session.loadingCached && !question && (
                    <div className="flex justify-center">
                        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                    </div>
                )}

                {!question && !session.loadingCached && (
                    <div className="flex flex-col items-center gap-4">
                        <PracticeSourcePicker value={session.source} onChange={session.setSource} disabled={loading} />
                        <DifficultyPicker value={session.difficulty} onChange={session.setDifficulty} />
                        <GenerateButton loading={loading} onClick={session.generateQuestion} />
                    </div>
                )}
            </div>

            {question && (
                <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 print:animate-none print:space-y-4 print:text-black">
                    <PracticePrintHeader
                        difficulty={session.generatedDifficulty || session.difficulty}
                        generatedAt={session.generatedAt}
                    />

                    <Card className="border-primary/50 shadow-lg print:border-0 print:shadow-none print:bg-transparent">
                        <CardHeader className="print:hidden">
                            <CardTitle className="flex flex-wrap justify-between items-center gap-2" data-testid="practice-question-title">
                                <span>{t.app.practiceProblem}</span>
                                <div className="flex flex-wrap items-center gap-2">
                                    <PracticeSourcePicker value={session.source} onChange={session.setSource} disabled={loading} />
                                    <DifficultySelect value={session.difficulty} onChange={session.setDifficulty} disabled={loading} />
                                    <GenerateButton loading={loading} onClick={session.generateQuestion} regenerate />
                                </div>
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="print:p-0">
                            {session.generatedAt && (
                                <p className="mb-3 text-xs text-muted-foreground print:hidden">
                                    {(t.practice.lastGeneratedAt || "Generated at {time}").replace("{time}", new Date(session.generatedAt).toLocaleString(language === "zh" ? "zh-CN" : "en-US"))}
                                </p>
                            )}
                            <div translate="no" className="notranslate">
                                <MarkdownRenderer content={question.questionText} className="font-medium print:font-normal" />
                                <QuestionFigure svg={question.figureSvg} />
                            </div>
                        </CardContent>
                    </Card>

                    <PracticePrintAnswerSpace
                        questionText={question.questionText}
                        answerText={question.answerText}
                        showAnswer={session.showAnswer}
                    />

                    <Card className="border-blue-200 print:hidden">
                        <CardHeader>
                            <CardTitle className="text-blue-600">
                                {t.app.yourAnswer || "Your Answer"}
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <Input
                                placeholder={t.app.answerPlaceholder || "Enter your answer..."}
                                value={session.userAnswer}
                                onChange={(e) => session.setUserAnswer(e.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                                    if (session.isSubmitted || session.grading || !session.userAnswer.trim()) return;
                                    event.preventDefault();
                                    void session.submitAnswer();
                                }}
                                disabled={session.isSubmitted}
                                className="text-lg"
                            />
                            <Textarea
                                placeholder={t.app.notesPlaceholder || "Record your thinking process (optional)..."}
                                value={session.notes}
                                onChange={(e) => session.setNotes(e.target.value)}
                                disabled={session.isSubmitted}
                                rows={3}
                            />
                        </CardContent>
                    </Card>

                    <div className="print:hidden">
                        <PracticeFeedback
                            isSubmitted={session.isSubmitted}
                            grading={session.grading}
                            isCorrect={session.isCorrect}
                            gradeFailed={session.gradeFailed}
                            gradeReason={session.gradeReason}
                            notes={session.notes}
                            canSubmit={!!session.userAnswer.trim()}
                            onSubmit={session.submitAnswer}
                            onReveal={session.revealAnswer}
                        />
                    </div>

                    {session.showAnswer && (
                        <div className="space-y-6 animate-in fade-in slide-in-from-top-2 print:animate-none print:space-y-4 print:border-t print:border-black/20 print:pt-4">
                            <div className="print:hidden">
                                <PracticeResultCard
                                    key={session.questionVersion}
                                    errorItemId={errorItemId}
                                    suggested={session.suggestedResult}
                                    question={question}
                                    difficulty={session.generatedDifficulty}
                                />
                            </div>
                            <Card className="bg-muted/50 print:border-0 print:shadow-none print:bg-transparent">
                                <CardHeader className="print:px-0 print:py-1">
                                    <CardTitle className="text-green-600 print:text-black print:text-base">{t.practice.correctAnswer}</CardTitle>
                                </CardHeader>
                                <CardContent className="print:px-0 print:pb-0">
                                    <MarkdownRenderer content={question.answerText} className="font-bold print:font-normal" />
                                </CardContent>
                            </Card>

                            <Card className="print:border-0 print:shadow-none print:bg-transparent">
                                <CardHeader className="print:px-0 print:py-1">
                                    <CardTitle className="print:text-black print:text-base">{t.practice.detailedAnalysis}</CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-4 print:px-0 print:pb-0">
                                    <MarkdownRenderer content={question.analysis} />
                                </CardContent>
                            </Card>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

function PracticeRoot() {
    const searchParams = useSearchParams();
    const { t } = useLanguage();
    const questionId = searchParams.get("questionId");
    const errorItemId = searchParams.get("id");

    usePageTitle(errorItemId ? t.practice.title : t.practice.history?.title || t.practice.title);

    if (questionId) {
        return (
            <div className="mx-auto max-w-3xl space-y-6 print:max-w-none print:space-y-0">
                <PracticeQuestionDetailView questionId={questionId} />
            </div>
        );
    }
    if (errorItemId) return <PracticeContent />;

    return <NotebookEntryRedirect targetSubpath="study?mode=practice" />;
}

export default function PracticePage() {
    return (
        <main className="min-h-screen px-4 py-6 md:px-8 md:py-8 print:min-h-0 print:p-0">
            <Suspense fallback={
                <div className="flex justify-center p-8">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
            }>
                <PracticeRoot />
            </Suspense>
        </main>
    );
}
