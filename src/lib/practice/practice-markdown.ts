import type { PracticeQuestionDetail } from "@/types/api";

const DIFFICULTY_LABELS = {
    zh: { easy: "简单", medium: "中等", hard: "困难", harder: "挑战" },
    en: { easy: "Easy", medium: "Medium", hard: "Hard", harder: "Harder" },
} as const;

export interface FormatPracticeMarkdownOptions {
    language?: "zh" | "en";
}

/**
 * 将提升页变式题格式化为 Markdown + LaTeX 文本，保留原有数学公式语法，
 * 便于用户一键复制或导出后在外部工具中继续排版、打印或归档。
 */
export function formatPracticeQuestionMarkdown(
    detail: Pick<PracticeQuestionDetail, "id" | "subject" | "difficulty" | "questionText" | "answerText" | "analysis" | "errorItem">,
    options: FormatPracticeMarkdownOptions = {},
): string {
    const lang = options.language === "en" ? "en" : "zh";
    const labels = DIFFICULTY_LABELS[lang];
    const difficultyLabel = detail.difficulty && detail.difficulty in labels
        ? labels[detail.difficulty as keyof typeof labels]
        : detail.difficulty || (lang === "en" ? "Unknown" : "未标注");

    const subjectName = detail.errorItem?.subject?.name?.trim() || detail.subject?.trim() || "";
    const tagNames = (detail.errorItem?.tags ?? [])
        .map((tag) => tag.name.trim())
        .filter(Boolean);
    const refLabel = detail.errorItem?.seqNo
        ? `#${detail.errorItem.seqNo}`
        : detail.errorItem?.shortId
            ? detail.errorItem.shortId
            : "";

    const metaLines: string[] = [];
    if (lang === "en") {
        if (subjectName) metaLines.push(`- **Subject**: ${subjectName}`);
        metaLines.push(`- **Difficulty**: ${difficultyLabel}`);
        if (tagNames.length > 0) metaLines.push(`- **Knowledge Points**: ${tagNames.join(", ")}`);
        if (refLabel) metaLines.push(`- **Original Question**: ${refLabel}`);
    } else {
        if (subjectName) metaLines.push(`- **学科**：${subjectName}`);
        metaLines.push(`- **难度**：${difficultyLabel}`);
        if (tagNames.length > 0) metaLines.push(`- **知识点**：${tagNames.join("、")}`);
        if (refLabel) metaLines.push(`- **来源原题**：${refLabel}`);
    }

    const title = lang === "en" ? "# Practice Variant" : "# 变式练习题";
    const questionHeading = lang === "en" ? "## Question" : "## 题目";
    const answerHeading = lang === "en" ? "## Answer" : "## 答案";
    const analysisHeading = lang === "en" ? "## Analysis" : "## 解析";

    const sections = [
        title,
        metaLines.join("\n"),
        `${questionHeading}\n\n${detail.questionText.trim()}`,
        `${answerHeading}\n\n${detail.answerText.trim()}`,
    ];
    if (detail.analysis.trim()) {
        sections.push(`${analysisHeading}\n\n${detail.analysis.trim()}`);
    }
    return sections.join("\n\n") + "\n";
}

/** 生成导出 Markdown 的安全文件名 */
export function buildPracticeMarkdownFilename(
    detail: Pick<PracticeQuestionDetail, "id" | "errorItem">,
): string {
    const suffix = detail.errorItem?.seqNo
        ? String(detail.errorItem.seqNo)
        : detail.errorItem?.shortId || detail.id.slice(0, 8);
    const safe = suffix.replace(/[^a-zA-Z0-9_-]/g, "");
    return `practice-variant-${safe || "question"}.md`;
}
