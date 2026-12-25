"use client";

import { useEffect, useRef, useState } from 'react';
import type { MathfieldElement } from 'mathlive';
import { renderToString } from 'katex';
import { MarkdownRenderer } from '@/components/markdown-renderer';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useLanguage } from '@/contexts/LanguageContext';
import type { FormulaRange } from '@/lib/markdown-math';
import { cn } from '@/lib/utils';

interface FormulaDialogProps {
    formulas: FormulaRange[];
    initial: FormulaRange | null;
    activeFormula?: FormulaRange | null;
    insertion: FormulaRange;
    onClose: () => void;
    onSave: (range: FormulaRange, tex: string) => void;
}

export function FormulaDialog({ formulas, initial, activeFormula = null, insertion, onClose, onSave }: FormulaDialogProps) {
    const { t, language } = useLanguage();
    const labels = t.markdownEditor;
    const [target, setTarget] = useState(initial);
    const [error, setError] = useState('');
    const [ready, setReady] = useState(false);
    const host = useRef<HTMLDivElement>(null);
    const keyboard = useRef<HTMLDivElement>(null);
    const input = useRef<MathfieldElement | null>(null);

    useEffect(() => {
        if (!target) return;
        let disposed = false;
        let cleanup: (() => void) | undefined;
        // 仅在打开编辑器时加载，字体沿用预览组件已引入的本地 KaTeX 样式。
        import('mathlive').then(({ MathfieldElement }) => {
            if (disposed || !host.current || !keyboard.current) return;
            MathfieldElement.fontsDirectory = null;
            MathfieldElement.soundsDirectory = null;
            MathfieldElement.locale = language;
            const field = new MathfieldElement();
            field.mathVirtualKeyboardPolicy = 'manual';
            field.className = '[&::part(menu-toggle)]:hidden block w-full overflow-x-auto rounded-lg border bg-background p-2 text-xl';
            field.setAttribute('aria-label', labels.formula);
            const keys = window.mathVirtualKeyboard;
            const previous = keys.container;
            const container = keyboard.current;
            const resize = () => { container.style.height = keys.boundingRect.height + 'px'; };
            keys.addEventListener('geometrychange', resize);
            cleanup = () => {
                keys.removeEventListener('geometrychange', resize);
                keys.hide();
                keys.container = previous;
                field.remove();
                input.current = null;
            };
            keys.container = keyboard.current;
            host.current.append(field);
            field.menuItems = [];
            field.value = target.tex;
            field.addEventListener('input', () => setError(''));
            input.current = field;
            field.focus();
            keys.show();
            resize();
            setReady(true);
        }).catch(() => {
            if (!disposed) setError(labels.loadFailed);
        });
        return () => {
            disposed = true;
            cleanup?.();
        };
    }, [target, language, labels]);

    function confirm() {
        const field = input.current;
        if (!target || !field) return;
        const tex = field.value.trim();
        if (!tex || field.errors.length || tex.includes('\\placeholder')) {
            setError(labels.invalid);
            return;
        }
        try {
            renderToString(tex, { throwOnError: true, displayMode: target.display });
        } catch {
            setError(labels.invalid);
            return;
        }
        onSave(target, tex);
    }

    return (
        <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
            <DialogContent className="max-w-2xl gap-3 overflow-y-auto p-3 sm:p-5" onOpenAutoFocus={e => e.preventDefault()}>
                <DialogHeader>
                    <DialogTitle>{labels.formula}</DialogTitle>
                    <DialogDescription>
                        {target
                            ? (formulas.length === 0 ? labels.emptyInsertHint : labels.editHint)
                            : labels.chooseFormula}
                    </DialogDescription>
                </DialogHeader>
                {target ? (
                    <>
                        <div ref={host} className="min-w-0" />
                        {!ready && !error && <p role="status">{t.common.loading}</p>}
                        <div ref={keyboard} className="min-w-0 [--keyboard-padding-top:0px]" />
                        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                        <div className="flex items-center justify-between gap-2">
                            {formulas.length > 0 ? (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    onClick={() => {
                                        setError('');
                                        setReady(false);
                                        setTarget(null);
                                    }}
                                >
                                    {labels.backToList}
                                </Button>
                            ) : <span />}
                            <div className="flex justify-end gap-2">
                                <Button type="button" variant="outline" onClick={onClose}>{t.common.cancel}</Button>
                                <Button type="button" disabled={!ready} onClick={confirm}>{t.common.confirm}</Button>
                            </div>
                        </div>
                    </>
                ) : (
                    <div className="grid min-w-0 gap-2">
                        {formulas.map((formula, i) => {
                            const isAtCursor = activeFormula?.start === formula.start && activeFormula?.end === formula.end;
                            return (
                                <button
                                    key={formula.start}
                                    type="button"
                                    className={cn(
                                        "flex items-center justify-between gap-3 rounded-md border p-3 text-left hover:bg-muted",
                                        isAtCursor && "border-primary/60 bg-accent/40"
                                    )}
                                    onClick={() => setTarget(formula)}
                                >
                                    <span className="flex min-w-0 items-center gap-3">
                                        <span className="text-xs text-muted-foreground">{i + 1}</span>
                                        <MarkdownRenderer content={'$' + formula.tex + '$'} />
                                    </span>
                                    {isAtCursor && (
                                        <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                                            {labels.atCursor}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                        <Button type="button" variant="outline" onClick={() => setTarget(insertion)}>{labels.insert}</Button>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
