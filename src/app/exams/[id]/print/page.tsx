"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BackButton } from "@/components/ui/back-button";
import { ExamFigureScaleBar } from "@/components/exam/exam-figure-scale-bar";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";
import { apiClient } from "@/lib/api-client";
import { EXAM_PRINT_CSS, buildExamHtmlDocument, examFileName } from "@/lib/exam/exam-print";
import { sanitizeReturnTo } from "@/lib/exam/exam-navigation";
import { KATEX_INLINE_CSS } from "@/lib/exam/katex-inline-css";
import {
    ANSWER_SPACE_STORAGE_KEY,
    EXAM_PRINT_INCLUDE_ANSWERS_STORAGE_KEY,
    EXAM_PRINT_MARKERS_STORAGE_KEY,
    DEFAULT_ANSWER_SPACE_MODE,
    isAnswerSpaceMode,
} from "@/lib/exam/exam-answer-space";
import { useExamPrintRegions } from "@/lib/hooks/use-exam-print-regions";
import type { AnswerSpaceMode } from "@/lib/exam/exam-answer-space";
import { useStoredChoice } from "@/lib/hooks/use-stored-choice";
import { useSavedAnswerSpaces } from "@/lib/hooks/use-saved-answer-spaces";
import type { AnswerSpaceChange } from "@/lib/hooks/use-saved-answer-spaces";
import type { FigureAlign, FigureSource } from "@/lib/figure-scale";
import type { ExamPaperDetail } from "@/types/api";
import { ExamPrintSheet } from "./exam-print-sheet";

const EMPTY_QUESTIONS: ExamPaperDetail["questions"] = [];

export default function ExamPrintPage() {
    const params = useParams();
    const searchParams = useSearchParams();
    const printBackUrl = sanitizeReturnTo(searchParams.get("returnTo")) ?? `/exams/${params.id}`;
    const { t, language } = useLanguage();
    const [paper, setPaper] = useState<ExamPaperDetail | null>(null);
    const [loadError, setLoadError] = useState(false);
    usePageTitle(t.exam.title, paper?.title, t.pageTitle.examPrint);
    // 「包含答案页」默认不勾选，选择结果记在本机浏览器，下次打印沿用
    const [includeAnswers, setIncludeAnswers] = useStoredChoice(EXAM_PRINT_INCLUDE_ANSWERS_STORAGE_KEY, ["1", "0"] as const, "0");
    // 题目定位二维码默认开启：拍照批改按二维码映射题目；关闭后打印版面与旧版一致
    const [showMarkers, setShowMarkers] = useStoredChoice(EXAM_PRINT_MARKERS_STORAGE_KEY, ["1", "0"] as const, "1");
    const [answerSpace, setAnswerSpace] = useState<AnswerSpaceMode>(DEFAULT_ANSWER_SPACE_MODE);
    const [uniformPreview, setUniformPreview] = useState<{ scale: number | null; align: FigureAlign | null }>({ scale: null, align: null });
    const sheetRef = useRef<HTMLDivElement>(null);

    const paperId = paper?.id;
    const saveAnswerSpaces = useCallback(async (changes: AnswerSpaceChange[]) => {
        if (!paperId) return;
        // 全部恢复默认时一次清除整卷，否则逐题保存
        if (changes.length > 1 && changes.every((change) => change.answerSpacePx === null)) {
            await apiClient.patch(`/api/exams/${paperId}`, { answerSpacePx: null });
            return;
        }
        await Promise.all(changes.map(({ id, answerSpacePx }) =>
            apiClient.patch(`/api/exams/${paperId}`, { questionId: id, answerSpacePx })));
    }, [paperId]);
    const {
        customSpaces,
        setSpace: setQuestionCustomSpace,
        resetAll: resetAllCustomSpaces,
        saveFailed: answerSpaceSaveFailed,
    } = useSavedAnswerSpaces(paper?.questions ?? EMPTY_QUESTIONS, saveAnswerSpaces);

    const existingRegions = useMemo(
        () => new Map((paper?.questions ?? EMPTY_QUESTIONS).map((question) => [question.id, question.printRegions ?? null])),
        [paper],
    );
    const existingMarkers = useMemo(
        () => new Map((paper?.questions ?? EMPTY_QUESTIONS).map((question) => [question.id, question.qrMarkers ?? null])),
        [paper],
    );
    // 打印版面取决于题序、题干、配图、分值、分组、留白与二维码开关；这些变化后重新测量
    const printLayoutKey = useMemo(() => {
        if (!paper) return "";
        return JSON.stringify({
            title: paper.title,
            groupByType: paper.groupByType,
            includeAnswers: includeAnswers === "1",
            showMarkers: showMarkers === "1",
            answerSpace,
            customSpaces,
            questions: paper.questions.map((question) => [
                question.id,
                question.order,
                question.status,
                question.questionText,
                question.answerText,
                question.figureSvg,
                question.figureImage,
                question.figureUploadImage,
                question.figureSource,
                question.figureScale,
                question.figureAlign,
                question.answerSpacePx,
                question.score,
                question.questionType,
            ]),
        });
    }, [paper, includeAnswers, showMarkers, answerSpace, customSpaces]);
    useExamPrintRegions({
        paperId: paper?.id,
        sheetRef,
        enabled: Boolean(paper) && showMarkers === "1",
        layoutKey: printLayoutKey,
        existingRegions,
        existingMarkers,
    });

    useEffect(() => {
        let saved: string | null = null;
        try {
            saved = localStorage.getItem(ANSWER_SPACE_STORAGE_KEY);
        } catch {
            // 无法读取本地存储时使用默认模式
        }
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 本地存储只能在客户端挂载后读取，避免与服务端渲染结果不一致
        if (isAnswerSpaceMode(saved)) setAnswerSpace(saved);
    }, []);

    const changeAnswerSpace = (value: string) => {
        if (!isAnswerSpaceMode(value)) return;
        setAnswerSpace(value);
        try {
            localStorage.setItem(ANSWER_SPACE_STORAGE_KEY, value);
        } catch {
            // 无痕模式等无法写入时只在本次生效
        }
    };

    useEffect(() => {
        apiClient.get<ExamPaperDetail>(`/api/exams/${params.id}`)
            .then(setPaper)
            .catch(() => setLoadError(true));
    }, [params.id]);

    if (!paper) {
        if (loadError) {
            return (
                <main className="min-h-screen bg-muted/30 p-8 print:bg-white">
                    <div className="mx-auto flex max-w-xl flex-col items-center gap-4 text-center">
                        <p className="font-semibold">{t.exam.printLoadFailed}</p>
                        <p className="text-sm text-muted-foreground">{t.exam.printLoadFailedHint}</p>
                        <BackButton fallbackUrl={printBackUrl} />
                    </div>
                </main>
            );
        }
        return <div className="p-8 text-center">{t.common.loading}</div>;
    }

    const figureQuestions = paper.questions.filter((question) => question.status === "ready" && question.questionText && Boolean(question.figureSvg || question.figureImage || question.figureUploadImage));
    const readyCount = paper.questions.filter((question) => question.status === "ready" && question.questionText).length;

    const saveQuestionFigureScale = async (questionId: string, figureScale: number, figureAlign: FigureAlign) => {
        await apiClient.patch(`/api/exams/${paper.id}`, { questionId, figureScale, figureAlign });
        setPaper((prev) => (prev ? {
            ...prev,
            questions: prev.questions.map((question) => (question.id === questionId ? { ...question, figureScale, figureAlign } : question)),
        } : prev));
    };

    const saveQuestionFigureSource = async (questionId: string, figureSource: FigureSource) => {
        await apiClient.patch(`/api/exams/${paper.id}`, { questionId, figureSource });
        setPaper((prev) => (prev ? {
            ...prev,
            questions: prev.questions.map((question) => (question.id === questionId ? { ...question, figureSource } : question)),
        } : prev));
    };

    const saveUniformFigureScale = async (patch: { figureScale?: number; figureAlign?: FigureAlign }) => {
        await apiClient.patch(`/api/exams/${paper.id}`, patch);
        setPaper((prev) => (prev ? {
            ...prev,
            questions: prev.questions.map((question) => ({ ...question, ...patch })),
        } : prev));
    };

    const downloadHtml = () => {
        if (!sheetRef.current) return;
        const clone = sheetRef.current.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".figure-scale-editor-controls, .answer-space-controls, .print\\:hidden").forEach((element) => element.remove());
        const html = buildExamHtmlDocument(paper.title, clone.outerHTML, language === "en" ? "en" : "zh-CN", KATEX_INLINE_CSS);
        const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = examFileName(paper.title);
        link.click();
        URL.revokeObjectURL(url);
    };

    return (
        <main className="min-h-screen bg-muted/30 print:bg-white">
            <style>{EXAM_PRINT_CSS}</style>
            <div className="print:hidden sticky top-0 z-10 border-b bg-background p-3 shadow-sm">
                <div className="max-w-4xl mx-auto flex flex-wrap items-center gap-3">
                    <BackButton fallbackUrl={printBackUrl} />
                    <span className="font-semibold">{t.exam.printTitle}</span>
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={includeAnswers === "1"} onCheckedChange={(value) => setIncludeAnswers(value === true ? "1" : "0")} />
                        {t.exam.includeAnswers}
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                        <Checkbox checked={showMarkers === "1"} onCheckedChange={(value) => setShowMarkers(value === true ? "1" : "0")} />
                        {t.exam.showQuestionMarkers}
                    </label>
                    <div className="flex items-center gap-2 text-sm">
                        <span className="shrink-0">{t.exam.answerSpace}</span>
                        <Select value={answerSpace} onValueChange={changeAnswerSpace}>
                            <SelectTrigger className="h-8 w-40" aria-label={t.exam.answerSpace}>
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="auto">{t.exam.answerSpaceAuto}</SelectItem>
                                <SelectItem value="none">{t.exam.answerSpaceNone}</SelectItem>
                                <SelectItem value="small">{t.exam.answerSpaceSmall}</SelectItem>
                                <SelectItem value="medium">{t.exam.answerSpaceMedium}</SelectItem>
                                <SelectItem value="large">{t.exam.answerSpaceLarge}</SelectItem>
                            </SelectContent>
                        </Select>
                        {Object.keys(customSpaces).length > 0 && (
                            <Button type="button" variant="ghost" size="sm" onClick={resetAllCustomSpaces}>
                                {t.exam.resetAllQuestionAnswerSpaces}
                            </Button>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-2 sm:ml-auto">
                        <Button variant="outline" size="sm" onClick={downloadHtml}>
                            <Download className="mr-2 h-4 w-4" />
                            {t.exam.downloadHtml}
                        </Button>
                        <Button size="sm" onClick={() => window.print()}>
                            <Printer className="mr-2 h-4 w-4" />
                            {t.exam.printNow}
                        </Button>
                    </div>
                    {answerSpace === "auto" && (
                        <p className="w-full text-xs text-muted-foreground">{t.exam.answerSpaceAutoHint}</p>
                    )}
                    {answerSpaceSaveFailed && (
                        <p className="w-full text-xs text-destructive">{t.exam.answerSpaceSaveFailed}</p>
                    )}
                    {readyCount < paper.questions.length && (
                        <p className="w-full text-xs text-muted-foreground">{t.exam.notReadyHint}</p>
                    )}
                    {figureQuestions.length > 0 && (
                        <ExamFigureScaleBar
                            scales={figureQuestions.map((question) => question.figureScale)}
                            aligns={figureQuestions.map((question) => question.figureAlign)}
                            onPreviewChange={setUniformPreview}
                            onSave={saveUniformFigureScale}
                        />
                    )}
                </div>
            </div>

            <ExamPrintSheet
                ref={sheetRef}
                paper={paper}
                includeAnswers={includeAnswers === "1"}
                showMarkers={showMarkers === "1"}
                answerSpace={answerSpace}
                customSpaces={customSpaces}
                uniformPreview={uniformPreview}
                onSaveFigureScale={saveQuestionFigureScale}
                onSaveFigureSource={saveQuestionFigureSource}
                onChangeCustomSpace={setQuestionCustomSpace}
            />
        </main>
    );
}
