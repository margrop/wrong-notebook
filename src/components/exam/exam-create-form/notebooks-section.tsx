"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { formatNotebookDisplayName, isSharedNotebook } from "@/lib/notebook-display";
import type { Notebook } from "@/types/api";

interface NotebooksSectionProps {
    notebooks: Notebook[];
    subjectIds: string[];
    onToggle: (id: string) => void;
    onToggleAll: () => void;
}

/** 错题本选择：多选，全部错题本超过一个时可一键全选 */
export function NotebooksSection({ notebooks, subjectIds, onToggle, onToggleAll }: NotebooksSectionProps) {
    const { t } = useLanguage();
    return (
        <div className="space-y-2">
            <div className="flex items-center justify-between">
                <Label>{t.exam.notebooks}</Label>
                {notebooks.length > 1 && (
                    <button
                        type="button"
                        className="text-xs text-primary hover:underline"
                        onClick={onToggleAll}
                    >
                        {t.exam.selectAll}
                    </button>
                )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {notebooks.map((notebook) => {
                    const sharedOwner = isSharedNotebook(notebook) ? notebook.ownerName?.trim() : "";
                    const fullTitle = formatNotebookDisplayName(notebook);
                    return (
                        <label
                            key={notebook.id}
                            title={fullTitle}
                            className="flex min-w-0 items-center gap-2 rounded-md border p-2 text-sm cursor-pointer hover:bg-muted/50"
                        >
                            <Checkbox checked={subjectIds.includes(notebook.id)} onCheckedChange={() => onToggle(notebook.id)} />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate">{notebook.name}</span>
                                {sharedOwner && (
                                    <span className="block truncate text-[11px] text-muted-foreground">{sharedOwner}</span>
                                )}
                            </span>
                            <span className="ml-auto shrink-0 text-xs text-muted-foreground">{notebook._count?.errorItems ?? ""}</span>
                        </label>
                    );
                })}
            </div>
        </div>
    );
}
