"use client";

import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { isAnswerSpaceMode } from "@/lib/exam/exam-answer-space";
import type { AnswerSpaceMode } from "@/lib/exam/exam-answer-space";

/** 答案与解析的排版位置：逐题紧跟题干下方，或集中到文末从新页起印 */
export type AnswerPlacement = "inline" | "end";

export function isAnswerPlacement(value: unknown): value is AnswerPlacement {
    return value === "inline" || value === "end";
}

/** 打印纸张尺寸：常规 A4 或活页本常用 B5 */
export type PrintPaperSize = "A4" | "B5";

export function isPrintPaperSize(value: unknown): value is PrintPaperSize {
    return value === "A4" || value === "B5";
}

/** 活页装订留边：无额外留边或左侧加大页边距用于打孔装订 */
export type PrintBindingMargin = "none" | "left";

export function isPrintBindingMargin(value: unknown): value is PrintBindingMargin {
    return value === "none" || value === "left";
}

/** 打印正文字号档位 */
export type PrintFontSize = "sm" | "md" | "lg";

export function isPrintFontSize(value: unknown): value is PrintFontSize {
    return value === "sm" || value === "md" || value === "lg";
}

export interface PrintDisplayOptions {
    showQuestionText: boolean;
    /** 是否打印拍照原图；题干已含配图时只控制无配图题的补充原图 */
    showOriginalImage: boolean;
    showAnswers: boolean;
    showAnalysis: boolean;
    /** 答案/解析位置：inline 逐题显示 | end 文末集中显示 */
    answerPlacement?: AnswerPlacement;
    showTags: boolean;
    imageScale: number;
    answerSpace?: AnswerSpaceMode;
    /** 紧凑排版：缩小页边距与题间距，允许长题跨页排布以减少大片空白 */
    compactLayout?: boolean;
    /** 打印纸张尺寸 */
    paperSize?: PrintPaperSize;
    /** 活页装订留边 */
    bindingMargin?: PrintBindingMargin;
    /** 打印正文字号 */
    fontSize?: PrintFontSize;
    /** 是否显示「题目 1」等序号 */
    showQuestionNumber?: boolean;
    /** 是否显示「来源 #XXXX」等错题编号 */
    showQuestionSource?: boolean;
}

interface PrintOptionsProps {
    options: PrintDisplayOptions;
    onChange: (patch: Partial<PrintDisplayOptions>) => void;
    hasCustomSpaces?: boolean;
    onResetCustomSpaces?: () => void;
}

interface ToggleOptionProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
    label: string;
}

function ToggleOption({ checked, onChange, label }: ToggleOptionProps) {
    return (
        <label className="flex items-center gap-1.5 text-xs sm:text-sm cursor-pointer whitespace-nowrap hover:text-primary transition-colors">
            <input
                type="checkbox"
                checked={checked}
                onChange={(e) => onChange(e.target.checked)}
                className="rounded border-gray-300 text-primary focus:ring-primary w-3.5 h-3.5 sm:w-4 sm:h-4"
            />
            {label}
        </label>
    );
}

/** 打印预览顶部的纸张、版式、图片缩放、留白档位和显示内容开关 */
export function PrintOptions({ options, onChange, hasCustomSpaces, onResetCustomSpaces }: PrintOptionsProps) {
    const { t } = useLanguage();
    const answerSpace = options.answerSpace ?? "auto";
    const answerPlacement = options.answerPlacement ?? "inline";
    const paperSize = options.paperSize ?? "A4";
    const bindingMargin = options.bindingMargin ?? "none";
    const fontSize = options.fontSize ?? "md";
    const showQuestionNumber = options.showQuestionNumber ?? true;
    const showQuestionSource = options.showQuestionSource ?? true;
    const hasAnswerContent = options.showAnswers || options.showAnalysis;

    return (
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
            <div className="flex items-center gap-1.5 text-xs sm:text-sm bg-muted/50 px-2 sm:px-3 py-1 rounded-md">
                <label htmlFor="print-preview-paper-size" className="whitespace-nowrap">
                    {t.printPreview.paperSize}:
                </label>
                <select
                    id="print-preview-paper-size"
                    value={paperSize}
                    onChange={(e) => {
                        if (isPrintPaperSize(e.target.value)) {
                            onChange({ paperSize: e.target.value });
                        }
                    }}
                    className="bg-background border rounded px-2 py-0.5 text-base md:text-sm"
                >
                    <option value="A4">{t.printPreview.paperSizeA4}</option>
                    <option value="B5">{t.printPreview.paperSizeB5}</option>
                </select>
            </div>

            <div className="flex items-center gap-1.5 text-xs sm:text-sm bg-muted/50 px-2 sm:px-3 py-1 rounded-md">
                <label htmlFor="print-preview-binding-margin" className="whitespace-nowrap">
                    {t.printPreview.bindingMargin}:
                </label>
                <select
                    id="print-preview-binding-margin"
                    value={bindingMargin}
                    onChange={(e) => {
                        if (isPrintBindingMargin(e.target.value)) {
                            onChange({ bindingMargin: e.target.value });
                        }
                    }}
                    className="bg-background border rounded px-2 py-0.5 text-base md:text-sm"
                >
                    <option value="none">{t.printPreview.bindingMarginNone}</option>
                    <option value="left">{t.printPreview.bindingMarginLeft}</option>
                </select>
            </div>

            <div className="flex items-center gap-1.5 text-xs sm:text-sm bg-muted/50 px-2 sm:px-3 py-1 rounded-md">
                <label htmlFor="print-preview-font-size" className="whitespace-nowrap">
                    {t.printPreview.fontSize}:
                </label>
                <select
                    id="print-preview-font-size"
                    value={fontSize}
                    onChange={(e) => {
                        if (isPrintFontSize(e.target.value)) {
                            onChange({ fontSize: e.target.value });
                        }
                    }}
                    className="bg-background border rounded px-2 py-0.5 text-base md:text-sm"
                >
                    <option value="sm">{t.printPreview.fontSizeSm}</option>
                    <option value="md">{t.printPreview.fontSizeMd}</option>
                    <option value="lg">{t.printPreview.fontSizeLg}</option>
                </select>
            </div>

            <div className="flex items-center gap-2 text-sm bg-muted/50 px-2 sm:px-3 py-1 rounded-md">
                <span className="whitespace-nowrap text-xs sm:text-sm">{t.printPreview?.imageScale || 'Image Scale'}: {options.imageScale}%</span>
                <input
                    type="range"
                    min="30"
                    max="100"
                    value={options.imageScale}
                    onChange={(e) => onChange({ imageScale: Number(e.target.value) })}
                    className="w-16 sm:w-20 accent-primary"
                />
            </div>

            <div className="flex items-center gap-2 text-xs sm:text-sm bg-muted/50 px-2 sm:px-3 py-1 rounded-md">
                <label htmlFor="print-preview-answer-space" className="whitespace-nowrap">
                    {t.exam.answerSpace}:
                </label>
                <select
                    id="print-preview-answer-space"
                    value={answerSpace}
                    onChange={(e) => {
                        if (isAnswerSpaceMode(e.target.value)) {
                            onChange({ answerSpace: e.target.value });
                        }
                    }}
                    className="bg-background border rounded px-2 py-0.5 text-base md:text-sm"
                >
                    <option value="auto">{t.exam.answerSpaceAuto}</option>
                    <option value="none">{t.exam.answerSpaceNone}</option>
                    <option value="small">{t.exam.answerSpaceSmall}</option>
                    <option value="medium">{t.exam.answerSpaceMedium}</option>
                    <option value="large">{t.exam.answerSpaceLarge}</option>
                </select>
                {hasCustomSpaces && onResetCustomSpaces && (
                    <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={onResetCustomSpaces}>
                        {t.exam.resetAllQuestionAnswerSpaces}
                    </Button>
                )}
            </div>

            <div className="flex flex-wrap gap-x-3 gap-y-1 sm:gap-4">
                <ToggleOption checked={options.showQuestionText} onChange={(v) => onChange({ showQuestionText: v })} label={t.printPreview?.showQuestionText || 'Question Text'} />
                <ToggleOption checked={options.showOriginalImage} onChange={(v) => onChange({ showOriginalImage: v })} label={t.printPreview?.showOriginalImage || 'Original Image'} />
                <ToggleOption checked={options.showAnswers} onChange={(v) => onChange({ showAnswers: v })} label={t.printPreview?.showAnswers || 'Show Answers'} />
                <ToggleOption checked={options.showAnalysis} onChange={(v) => onChange({ showAnalysis: v })} label={t.printPreview?.showAnalysis || 'Show Analysis'} />
                <ToggleOption checked={options.showTags} onChange={(v) => onChange({ showTags: v })} label={t.printPreview?.showTags || 'Show Tags'} />
                <ToggleOption checked={showQuestionNumber} onChange={(v) => onChange({ showQuestionNumber: v })} label={t.printPreview.showQuestionNumber} />
                <ToggleOption checked={showQuestionSource} onChange={(v) => onChange({ showQuestionSource: v })} label={t.printPreview.showQuestionSource} />
                <ToggleOption checked={Boolean(options.compactLayout)} onChange={(v) => onChange({ compactLayout: v })} label={t.printPreview?.compactLayout || 'Compact Layout'} />
            </div>

            {hasAnswerContent && (
                <div className="flex items-center gap-2 text-xs sm:text-sm bg-muted/50 px-2 sm:px-3 py-1 rounded-md">
                    <label htmlFor="print-preview-answer-placement" className="whitespace-nowrap">
                        {t.printPreview.answerPlacement}:
                    </label>
                    <select
                        id="print-preview-answer-placement"
                        value={answerPlacement}
                        onChange={(e) => {
                            if (isAnswerPlacement(e.target.value)) {
                                onChange({ answerPlacement: e.target.value });
                            }
                        }}
                        className="bg-background border rounded px-2 py-0.5 text-base md:text-sm"
                    >
                        <option value="inline">{t.printPreview.answerPlacementInline}</option>
                        <option value="end">{t.printPreview.answerPlacementEnd}</option>
                    </select>
                </div>
            )}
        </div>
    );
}
