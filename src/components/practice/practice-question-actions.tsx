"use client";

import { useState } from "react";
import { Check, Copy, Download, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "@/lib/feedback";
import {
    buildPracticeMarkdownFilename,
    formatPracticeQuestionMarkdown,
} from "@/lib/practice/practice-markdown";
import type { PracticeQuestionDetail } from "@/types/api";

export type PracticeExportableQuestion = Pick<
    PracticeQuestionDetail,
    "id" | "subject" | "difficulty" | "questionText" | "answerText" | "analysis" | "errorItem"
>;

interface PracticeQuestionActionsProps {
    question: PracticeExportableQuestion;
}

/** 变式练习题通用操作栏：直接打印本题、复制与导出 Markdown */
export function PracticeQuestionActions({ question }: PracticeQuestionActionsProps) {
    const { t, language } = useLanguage();
    const [copiedMd, setCopiedMd] = useState(false);

    const handlePrint = () => {
        if (typeof window === "undefined") return;
        window.print();
    };

    const handleCopyMarkdown = async () => {
        const markdown = formatPracticeQuestionMarkdown(question, {
            language: language === "en" ? "en" : "zh",
        });
        try {
            await navigator.clipboard.writeText(markdown);
            setCopiedMd(true);
            toast.success(t.practice.history?.copyMarkdownSuccess || "Copied Markdown");
            window.setTimeout(() => setCopiedMd(false), 2000);
        } catch {
            toast.error(t.practice.history?.copyMarkdownFailed || "Failed to copy");
        }
    };

    const handleExportMarkdown = () => {
        const markdown = formatPracticeQuestionMarkdown(question, {
            language: language === "en" ? "en" : "zh",
        });
        const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = buildPracticeMarkdownFilename(question);
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    };

    return (
        <>
            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handlePrint}
                data-testid="print-practice-question"
            >
                <Printer className="mr-1.5 h-4 w-4" />
                {t.practice.printQuestion || "Print Question"}
            </Button>
            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyMarkdown()}
                data-testid="copy-practice-markdown"
            >
                {copiedMd ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
                {copiedMd
                    ? (t.practice.history?.copiedMarkdown || "Copied")
                    : (t.practice.history?.copyMarkdown || "Copy Markdown")}
            </Button>
            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportMarkdown}
                data-testid="export-practice-markdown"
            >
                <Download className="mr-1.5 h-4 w-4" />
                {t.practice.history?.exportMarkdown || "Export Markdown"}
            </Button>
        </>
    );
}
