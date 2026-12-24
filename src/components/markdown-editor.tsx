"use client";

import { useId, useState } from "react";
import type { ComponentProps, ReactNode, Ref } from "react";
import { Code2, Eye } from "lucide-react";
import { FormulaDialog } from "@/components/formula-editor/formula-dialog";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { applyFormula, editableFormulas } from "@/lib/markdown-math";
import type { FormulaRange } from "@/lib/markdown-math";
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
 * 支持 Markdown 与 LaTeX 的编辑框：可在「源代码」和「预览」之间切换，
 * 预览与题目页面使用同一个渲染器，所见即最终显示效果。
 */
export function MarkdownEditor({ value, onChange, className, textareaRef, sourceTools, defaultMode = "source", ...textareaProps }: MarkdownEditorProps) {
    const { t } = useLanguage();
    const [mode, setMode] = useState<EditorMode>(defaultMode);
    const panelId = useId();

    const tabs: { mode: EditorMode; label: string; icon: typeof Code2 }[] = [
        { mode: "source", label: t.markdownEditor.source, icon: Code2 },
        { mode: "preview", label: t.markdownEditor.preview, icon: Eye },
    ];

    const [editing, setEditing] = useState<{
        source: string;
        formulas: FormulaRange[];
        initial: FormulaRange | null;
        insertion: FormulaRange;
    } | null>(null);
    const canEdit = !textareaProps.disabled && !textareaProps.readOnly;

    function openFormula(clicked?: Element) {
        const panel = document.getElementById(panelId);
        const cursor = panel?.querySelector("textarea")?.selectionStart ?? value.length;
        const formulas = editableFormulas(value);
        const current = formulas.find(f => f.start <= cursor && cursor <= f.end);
        // 按原始位置回写，避免同名公式被同时替换。无法确认映射时展示列表。
        const nodes = Array.from(panel?.querySelectorAll(".katex") ?? []);
        const matches = clicked && nodes.length === formulas.length && nodes.every((node, i) =>
            node.querySelector("annotation")?.textContent?.trim() === formulas[i].tex);
        const selected = clicked && matches ? formulas[nodes.indexOf(clicked)] : current;
        const offset = cursor;
        const insertion = { start: offset, end: offset, tex: "", display: false };
        setEditing({ source: value, formulas, insertion, initial: selected ?? (formulas.length ? null : insertion) });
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
                    <Textarea ref={textareaRef} value={value} onChange={(e) => onChange(e.target.value)} className={className} {...textareaProps} />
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
