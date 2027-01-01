import { isAnswerSpaceMode } from "@/lib/exam/exam-answer-space";
import {
    isAnswerPlacement,
    isPrintBindingMargin,
    isPrintFontSize,
    isPrintPaperSize,
} from "@/components/print-preview/print-options";
import type { PrintDisplayOptions } from "@/components/print-preview/print-options";

/** 错题打印显示选项在本机浏览器中的保存键 */
export const PRINT_OPTIONS_STORAGE_KEY = "print-preview-options";

export const DEFAULT_PRINT_OPTIONS: PrintDisplayOptions = {
    // 文字模式默认开启：题干自带的配图随文字打印，不再默认把拍照原图铺满纸张
    showQuestionText: true,
    // 旧版本总是带原图；新增开关保留，仅控制文字模式无配图时的原图补充
    showOriginalImage: true,
    showAnswers: false,
    showAnalysis: false,
    answerPlacement: "inline",
    showTags: false,
    imageScale: 70,
    answerSpace: "auto",
    compactLayout: false,
    paperSize: "A4",
    bindingMargin: "none",
    fontSize: "md",
    showQuestionNumber: true,
    showQuestionSource: true,
};

const BOOLEAN_KEYS = [
    "showQuestionText",
    "showOriginalImage",
    "showAnswers",
    "showAnalysis",
    "showTags",
    "compactLayout",
    "showQuestionNumber",
    "showQuestionSource",
] as const;

/** 解析本地保存的显示选项；字段缺失或不合法时回退默认值 */
export function parseStoredPrintOptions(raw: string | null): PrintDisplayOptions {
    const result: PrintDisplayOptions = { ...DEFAULT_PRINT_OPTIONS };
    if (!raw) return result;
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return result;
    }
    if (!parsed || typeof parsed !== "object") return result;
    const stored = parsed as Record<string, unknown>;
    for (const key of BOOLEAN_KEYS) {
        if (typeof stored[key] === "boolean") result[key] = stored[key];
    }
    if (typeof stored.imageScale === "number" && Number.isFinite(stored.imageScale)) {
        result.imageScale = Math.min(100, Math.max(30, Math.round(stored.imageScale)));
    }
    if (isAnswerSpaceMode(stored.answerSpace)) result.answerSpace = stored.answerSpace;
    if (isAnswerPlacement(stored.answerPlacement)) result.answerPlacement = stored.answerPlacement;
    if (isPrintPaperSize(stored.paperSize)) result.paperSize = stored.paperSize;
    if (isPrintBindingMargin(stored.bindingMargin)) result.bindingMargin = stored.bindingMargin;
    if (isPrintFontSize(stored.fontSize)) result.fontSize = stored.fontSize;
    return result;
}

/** 生成打印预览对应的 @page 规则（支持 A4/B5、紧凑边距与左侧活页装订留边） */
export function buildPrintPageCss(options: Pick<PrintDisplayOptions, "paperSize" | "compactLayout" | "bindingMargin">): string {
    const size = options.paperSize === "B5" ? "B5" : "A4";
    const compact = Boolean(options.compactLayout);
    const leftBinding = options.bindingMargin === "left";
    const margin = compact
        ? (leftBinding ? "1cm 1cm 1cm 2.2cm" : "1cm")
        : (leftBinding ? "1.5cm 1.5cm 1.5cm 2.5cm" : "1.5cm");
    return `@page { size: ${size}; margin: ${margin}; }`;
}

export function readStoredPrintOptions(): PrintDisplayOptions {
    try {
        return parseStoredPrintOptions(localStorage.getItem(PRINT_OPTIONS_STORAGE_KEY));
    } catch {
        return { ...DEFAULT_PRINT_OPTIONS };
    }
}

export function writeStoredPrintOptions(options: PrintDisplayOptions): void {
    try {
        localStorage.setItem(PRINT_OPTIONS_STORAGE_KEY, JSON.stringify(options));
    } catch {
        // 无痕模式等无法写入时只在本次生效
    }
}
