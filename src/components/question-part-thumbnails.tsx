"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { MAX_QUESTION_PARTS } from "@/lib/import/question-import-flow";

export interface PartControls {
    parts: string[];
    onEdit: (index: number) => void;
    onRemove: (index: number) => void;
}

interface QuestionPartThumbnailsProps extends PartControls {
    busy?: boolean;
    current?: string;
}

export function QuestionPartThumbnails({ parts, onEdit, onRemove, busy, current }: QuestionPartThumbnailsProps) {
    const { t } = useLanguage();
    const [preview, setPreview] = useState<number | null>(null);
    const label = (index: number) => t.upload.parts.part.replace("{n}", String(index + 1));
    return (
        <>
            <ol className="flex gap-2 overflow-x-auto text-xs text-muted-foreground">
                {parts.map((url, index) => (
                    <li key={index} className="shrink-0">
                        <button type="button" disabled={busy} onClick={() => setPreview(index)} className="rounded border p-1 hover:border-primary">
                            <img src={url} alt="" loading="lazy" decoding="async" className="h-10 w-12 bg-white object-contain sm:h-14 sm:w-20" />
                            {label(index)}
                        </button>
                    </li>
                ))}
                {current && (
                    <li className="shrink-0 rounded border border-primary p-1 text-center text-primary">
                        <img src={current} alt="" loading="lazy" decoding="async" className="h-10 w-12 bg-white object-contain sm:h-14 sm:w-20" />
                        {t.upload.parts.current}
                    </li>
                )}
            </ol>
            {current && parts.length + 1 === MAX_QUESTION_PARTS && (
                <p className="text-xs text-muted-foreground">{t.upload.parts.max.replace("{max}", String(MAX_QUESTION_PARTS))}</p>
            )}
            {preview !== null && (
                <Dialog open onOpenChange={(open) => { if (!open) setPreview(null); }}>
                    <DialogContent>
                        <DialogHeader><DialogTitle>{label(preview)}</DialogTitle></DialogHeader>
                        <img src={parts[preview]} alt={label(preview)} className="max-h-[60dvh] w-full object-contain" />
                        <div className="flex justify-end gap-2">
                            <Button variant="outline" disabled={busy} onClick={() => { setPreview(null); onRemove(preview); }}>
                                {t.common.delete}
                            </Button>
                            <Button disabled={busy} onClick={() => { setPreview(null); onEdit(preview); }}>
                                {t.upload.parts.edit}
                            </Button>
                        </div>
                    </DialogContent>
                </Dialog>
            )}
        </>
    );
}
