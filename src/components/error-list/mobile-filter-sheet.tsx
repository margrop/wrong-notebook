"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorListFiltersPanel } from "@/components/error-list/error-list-filters-panel";
import type { KnowledgeFilterChange } from "@/components/error-list/error-list-filters-panel";
import { useLanguage } from "@/contexts/LanguageContext";
import type { PaperLevelFilter as PaperLevel } from "@/lib/error-list/error-list-filters";

interface MobileFilterSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    gradeSemester: string;
    tag: string | null;
    paperLevel: PaperLevel;
    questionTypes: string[];
    subjectName?: string;
    tagSet: string;
    onKnowledgeChange: (change: KnowledgeFilterChange) => void;
    onPaperLevelChange: (value: PaperLevel) => void;
    onQuestionTypesChange: (value: string[]) => void;
    /** 清除全部筛选并关闭抽屉 */
    onClearFilters: () => void;
}

/** 移动端筛选抽屉：把桌面内联的高级筛选收进对话框，避免窄屏长表单挤占列表 */
export function MobileFilterSheet({
    open,
    onOpenChange,
    gradeSemester,
    tag,
    paperLevel,
    questionTypes,
    subjectName,
    tagSet,
    onKnowledgeChange,
    onPaperLevelChange,
    onQuestionTypesChange,
    onClearFilters,
}: MobileFilterSheetProps) {
    const { t } = useLanguage();
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{t.notebook.filtersTitle}</DialogTitle>
                </DialogHeader>
                <ErrorListFiltersPanel
                    gradeSemester={gradeSemester}
                    tag={tag}
                    paperLevel={paperLevel}
                    questionTypes={questionTypes}
                    subjectName={subjectName}
                    tagSet={tagSet}
                    onKnowledgeChange={onKnowledgeChange}
                    onPaperLevelChange={onPaperLevelChange}
                    onQuestionTypesChange={onQuestionTypesChange}
                />
                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={() => { onClearFilters(); onOpenChange(false); }}>
                        {t.notebook.clearFilters}
                    </Button>
                    <Button onClick={() => onOpenChange(false)}>{t.notebook.applyFilters}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
