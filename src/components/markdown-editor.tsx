"use client";

import { useDeferredValue, useId, useState } from "react";
import type { ComponentProps, ReactNode, Ref } from "react";
import { ChevronDown, ChevronUp, Code2, Eye } from "lucide-react";
import { FormulaDialog } from "@/components/formula-editor/formula-dialog";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { applyFormula, editableFormulas } from "@/lib/markdown-math";
import type { FormulaRange } from "@/lib/markdown-math";
import {
    insertMathSnippet,
    MORE_MATH_SNIPPETS,
    PRIMARY_MATH_SNIPPETS,
} from "@/lib/math-editor-snippets";
import type { MathSnippet } from "@/lib/math-editor-snippets";
import { cn } from "@/lib/utils";

type EditorMode = "source" | "preview";

interface MarkdownEditorProps extends Omit<ComponentProps<"textarea">, "value" | "onChange"> {
    defaultMode?: EditorMode;
    sourceTools?: ReactNode;
    value: string;
    onChange: (value: string) => void;
    /** 外部拼音工具等需要按光标位置插入内容时传入 */
    textareaRef?: Ref<HTMLTextAreaElement>;
}

/**
 * 支持 Markdown 与 LaTeX 的编辑框：
 * - 源码模式下提供常用数学符号快捷工具栏（自动补齐公式定界符并定位光标）；
 * - 桌面/平板端（md 及以上）在编辑框下方提供可折叠实时预览，手机端保持「源代码 / 预览」Tab 切换；
 * - 预览与题目页面使用同一个渲染器，所见即最终显示效果。
 */
export function MarkdownEditor({ value, onChange, className, textareaRef, sourceTools, defaultMode = "source", ...textareaProps }: MarkdownEditorProps) {
    const { t } = useLanguage();
    const [mode, setMode] = useState<EditorMode>(defaultMode);
    const [moreSymbolsOpen, setMoreSymbolsOpen] = useState(false);
    const [livePreviewOpen, setLivePreviewOpen] = useState(true);
    const deferredValue = useDeferredValue(value);
    const panelId = useId();

    const tabs: { mode: EditorMode; label: string; icon: typeof Code2 }[] = [
        { mode: "source", label: t.markdownEditor.source, icon: Code2 },
        { mode: "preview", label: t.markdownEditor.preview, icon: Eye },
    ];

    const [editing, setEditing] = useState<{
        source: string;
        formulas: FormulaRange[];
        activeFormula: FormulaRange | null;
        initial: FormulaRange | null;
        insertion: FormulaRange;
    } | null>(null);
    const canEdit = !textareaProps.disabled && !textareaProps.readOnly;

    function getTextarea(): HTMLTextAreaElement | null {
        return document.getElementById(panelId)?.querySelector("textarea") ?? null;
    }

    function openFormula(clicked?: Element) {
        const panel = document.getElementById(panelId);
        const cursor = getTextarea()?.selectionStart ?? value.length;
        const formulas = editableFormulas(value);
        const current = formulas.find(f => f.start <= cursor && cursor <= f.end) ?? null;
        // 按原始位置回写，避免同名公式被同时替换。无法确认映射时展示列表。
        const nodes = Array.from(panel?.querySelectorAll(".katex") ?? []);
        const matches = clicked && nodes.length === formulas.length && nodes.every((node, i) =>
            node.querySelector("annotation")?.textContent?.trim() === formulas[i].tex);
        // 仅在预览区直接点击具体公式时跳过列表；点击顶部「公式编辑」按钮时有公式统一先展示选择列表。
        const selected = clicked && matches ? formulas[nodes.indexOf(clicked)] : null;
        const offset = cursor;
        const insertion = { start: offset, end: offset, tex: "", display: false };
        setEditing({
            source: value,
            formulas,
            activeFormula: current,
            insertion,
            initial: selected ?? (formulas.length ? null : insertion),
        });
    }

    function handleInsertSnippet(snippet: MathSnippet) {
        const textarea = getTextarea();
        const start = textarea?.selectionStart ?? value.length;
        const end = textarea?.selectionEnd ?? start;
        const next = insertMathSnippet(value, start, end, snippet);
        onChange(next.value);
        // 等受控组件完成渲染后再恢复焦点与光标，方便连续输入公式内容
        requestAnimationFrame(() => {
            const target = getTextarea();
            if (!target) return;
            target.focus();
            target.setSelectionRange(next.selectionStart, next.selectionEnd);
        });
    }

    function renderSnippetButton(snippet: MathSnippet) {
        const label = t.markdownEditor.snippets[snippet.id];
        return (
            <button
                key={snippet.id}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => handleInsertSnippet(snippet)}
                title={label}
                aria-label={label}
                className="h-7 shrink-0 rounded border bg-background px-2 font-mono text-xs text-foreground transition-colors hover:bg-accent"
            >
                {snippet.symbol}
            </button>
        );
    }

    return (
        <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-end gap-2">
                {canEdit && (
                    <button type="button" className="rounded-md border px-2.5 py-1.5 text-xs font-medium hover:bg-muted" onClick={() => openFormula()}>
                        <span aria-hidden="true">∑ </span>{t.markdownEditor.formula}
                    </button>
                )}
                {editing && editing.source === value && canEdit && (
                    <FormulaDialog
                        formulas={editing.formulas}
                        activeFormula={editing.activeFormula}
                        initial={editing.initial}
                        insertion={editing.insertion}
                        onClose={() => setEditing(null)}
                        onSave={(range, tex) => {
                            onChange(applyFormula(value, range, tex));
                            setEditing(null);
                        }}
                    />
                )}
                <div role="tablist" aria-label={t.markdownEditor.modeLabel} className="inline-flex rounded-md border bg-muted/40 p-0.5">
                    {tabs.map(({ mode: tabMode, label, icon: Icon }) => (
                        <button
                            key={tabMode}
                            type="button"
                            role="tab"
                            aria-selected={mode === tabMode}
                            aria-controls={panelId}
                            onClick={() => setMode(tabMode)}
                            className={cn(
                                "flex items-center gap-1 rounded px-2.5 py-1 text-xs transition-colors",
                                mode === tabMode ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            <Icon className="h-3.5 w-3.5" />
                            {label}
                        </button>
                    ))}
                </div>
            </div>
            <div id={panelId} role="tabpanel">
                {mode === "source" ? (
                    <div className="space-y-2">
                        {canEdit && (
                            <div role="toolbar" aria-label={t.markdownEditor.mathToolbarLabel} className="space-y-1.5">
                                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 md:flex-wrap md:overflow-visible md:pb-0">
                                    {PRIMARY_MATH_SNIPPETS.map(renderSnippetButton)}
                                    <button
                                        type="button"
                                        onMouseDown={(event) => event.preventDefault()}
                                        onClick={() => setMoreSymbolsOpen((prev) => !prev)}
                                        aria-expanded={moreSymbolsOpen}
                                        className="flex h-7 shrink-0 items-center gap-0.5 rounded border bg-muted/40 px-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
                                    >
                                        {moreSymbolsOpen ? t.markdownEditor.collapseSymbols : t.markdownEditor.moreSymbols}
                                        {moreSymbolsOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                    </button>
                                </div>
                                {moreSymbolsOpen && (
                                    <div className="flex flex-wrap items-center gap-1 rounded-md border bg-muted/30 p-1.5">
                                        {MORE_MATH_SNIPPETS.map(renderSnippetButton)}
                                    </div>
                                )}
                            </div>
                        )}
                        <Textarea ref={textareaRef} value={value} onChange={(e) => onChange(e.target.value)} className={className} {...textareaProps} />
                        <div className="hidden rounded-md border bg-muted/20 md:block" data-testid="markdown-live-preview">
                            <button
                                type="button"
                                onClick={() => setLivePreviewOpen((prev) => !prev)}
                                aria-expanded={livePreviewOpen}
                                aria-label={livePreviewOpen ? t.markdownEditor.collapseLivePreview : t.markdownEditor.expandLivePreview}
                                className="flex w-full items-center justify-between px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                            >
                                <span className="flex items-center gap-1.5">
                                    <Eye className="h-3.5 w-3.5" />
                                    {t.markdownEditor.livePreview}
                                </span>
                                {livePreviewOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                            </button>
                            {livePreviewOpen && (
                                <div
                                    className={cn(
                                        "max-h-72 overflow-y-auto border-t px-3 py-2",
                                        canEdit && "[&_.katex]:cursor-pointer [&_.katex:hover]:bg-accent"
                                    )}
                                    onClick={event => {
                                        const formula = (event.target as Element).closest(".katex");
                                        if (formula && canEdit) openFormula(formula);
                                    }}
                                >
                                    {deferredValue.trim()
                                        ? <MarkdownRenderer content={deferredValue} />
                                        : <p className="text-sm italic text-muted-foreground">{t.markdownEditor.empty}</p>}
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    <div
                        className={cn("min-h-24 cursor-text rounded-md border bg-muted/20 px-3 py-2", canEdit && "[&_.katex]:cursor-pointer [&_.katex:hover]:bg-accent")}
                        onClick={event => {
                            const formula = (event.target as Element).closest(".katex");
                            if (formula && canEdit) openFormula(formula);
                        }}
                        onDoubleClick={event => {
                            if (!(event.target as Element).closest(".katex")) setMode("source");
                        }}
                        title={t.markdownEditor.doubleClickToEdit}
                    >
                        {value.trim()
                            ? <MarkdownRenderer content={value} />
                            : <p className="text-sm italic text-muted-foreground">{t.markdownEditor.empty}</p>}
                    </div>
                )}
            </div>
            {mode === "source" && sourceTools}
        </div>
    );
}
