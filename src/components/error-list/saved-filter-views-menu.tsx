"use client";

import { useState } from "react";
import { Bookmark, Check, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/contexts/LanguageContext";
import { matchesSavedFilterView } from "@/lib/error-list/saved-filter-views";
import type { SavedFilterView } from "@/lib/error-list/saved-filter-views";
import type { ErrorListFilters } from "@/lib/error-list/error-list-filters";

interface SavedFilterViewsMenuProps {
    views: SavedFilterView[];
    filters: ErrorListFilters;
    onApply: (filters: ErrorListFilters) => void;
    onSave: (name: string) => void;
    onDelete: (id: string) => void;
}

/** 「常用筛选」下拉：应用、保存和删除本地筛选视图 */
export function SavedFilterViewsMenu({ views, filters, onApply, onSave, onDelete }: SavedFilterViewsMenuProps) {
    const { t } = useLanguage();
    const [dialogOpen, setDialogOpen] = useState(false);
    const [name, setName] = useState("");
    const matchedView = views.find((view) => matchesSavedFilterView(view, filters));

    const openSaveDialog = () => {
        setName(matchedView?.name ?? "");
        setDialogOpen(true);
    };

    const save = () => {
        const trimmed = name.trim();
        if (!trimmed) return;
        onSave(trimmed);
        setDialogOpen(false);
    };

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="h-10">
                        <Bookmark className="mr-2 h-4 w-4" />
                        {t.notebook.savedFilters}
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuLabel>{t.notebook.savedFilters}</DropdownMenuLabel>
                    {views.length === 0 ? (
                        <DropdownMenuItem disabled>{t.notebook.savedFiltersEmpty}</DropdownMenuItem>
                    ) : (
                        views.map((view) => (
                            <DropdownMenuItem key={view.id} onClick={() => onApply(view.filters)} className="flex items-center justify-between gap-2">
                                <span className="flex min-w-0 items-center gap-2">
                                    {matchesSavedFilterView(view, filters) && <Check className="h-3.5 w-3.5 shrink-0" />}
                                    <span className="truncate">{view.name}</span>
                                </span>
                                <button
                                    type="button"
                                    aria-label={t.notebook.deleteSavedFilter}
                                    title={t.notebook.deleteSavedFilter}
                                    className="shrink-0 rounded p-1 text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
                                    onClick={(event) => {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        onDelete(view.id);
                                    }}
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                </button>
                            </DropdownMenuItem>
                        ))
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={openSaveDialog}>
                        {t.notebook.saveCurrentFilters}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>

            <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t.notebook.savedFiltersDialogTitle}</DialogTitle>
                        <DialogDescription>
                            {matchedView
                                ? t.notebook.savedFiltersSaved
                                : t.notebook.saveCurrentFilters}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2 py-2">
                        <label htmlFor="saved-filter-view-name" className="text-sm text-muted-foreground">
                            {t.notebook.savedFiltersNameLabel}
                        </label>
                        <Input
                            id="saved-filter-view-name"
                            value={name}
                            placeholder={t.notebook.savedFiltersNamePlaceholder}
                            onChange={(event) => setName(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") save();
                            }}
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setDialogOpen(false)}>{t.common.cancel}</Button>
                        <Button onClick={save} disabled={!name.trim()}>{t.notebook.savedFiltersSave}</Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
