"use client";

import React, { useMemo } from "react";
import katex from "katex";
import { cleanMarkdown } from "@/lib/markdown-utils";
import { buildQuestionSummary } from "@/lib/question/question-summary";
import "katex/dist/katex.min.css";

interface QuestionSummaryProps {
    text: string | null | undefined;
    maxLength: number;
    className?: string;
}

type RenderedPart = { type: "text"; value: string } | { type: "html"; html: string };

/** 行内渲染公式；KaTeX 无法解析时退回到纯文本 */
function renderMath(tex: string): RenderedPart {
    try {
        return {
            type: "html",
            html: katex.renderToString(tex, { displayMode: false, throwOnError: true, strict: "ignore" }),
        };
    } catch {
        return { type: "text", value: cleanMarkdown(`$${tex}$`) };
    }
}

/** 错题卡片的题干摘要：文字去掉 Markdown 格式，公式用 KaTeX 行内渲染 */
export const QuestionSummary = React.memo(function QuestionSummary({
    text,
    maxLength,
    className = "",
}: QuestionSummaryProps) {
    const renderedParts = useMemo<RenderedPart[]>(() => {
        const parts = buildQuestionSummary(text, maxLength);
        return parts.map((part) => (part.type === "text" ? part : renderMath(part.tex)));
    }, [text, maxLength]);

    return (
        <div translate="no" className={`notranslate [&_.katex]:text-[1.05em] ${className}`}>
            {renderedParts.map((part, index) => (
                part.type === "html"
                    // KaTeX 输出已转义用户内容（默认 trust: false），可直接插入
                    ? <span key={index} dangerouslySetInnerHTML={{ __html: part.html }} />
                    : <span key={index}>{part.value}</span>
            ))}
        </div>
    );
});
