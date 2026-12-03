"use client";

import { useState } from "react";
import { ArrowRightLeft, FileJson, ListChecks, PencilLine, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BatchEditDialog } from "@/components/error-list/batch-edit-dialog";
import { BatchProgress } from "@/components/error-list/batch-progress";
import { ExportQuestionsDialog } from "@/components/error-list/export-questions-dialog";
import { MoveToNotebookDialog } from "@/components/error-list/move-to-notebook-dialog";
import { QuestionSimilarityDialog } from "@/components/question-similarity-dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import type { BatchRunnerState } from "@/lib/hooks/use-batch-runner";

interface ErrorListSelectionBarProps {
    selectedIds: string[];
    deleting: boolean;
    onCancel: () => void;
    onDelete: () => void;
    /** 批量移动成功后由列表退出多选模式并刷新 */
    onMoved: () => void;
    /** 批量编辑成功后由列表刷新卡片，选中状态保留 */
    onEdited: () => void;
    /** 全选当前筛选结果（跨页批量操作） */
    onSelectAll: () => void;
    /** 批量删除的进度与失败重试状态 */
    batchState: BatchRunnerState;
    onCancelBatch: () => void;
    onRetryBatch: () => void;
}

export function ErrorListSelectionBar({
    selectedIds,
    deleting,
    onCancel,
    onDelete,
    onMoved,
    onEdited,
    onSelectAll,
    batchState,
    onCancelBatch,
    onRetryBatch,
}: ErrorListSelectionBarProps) {
    const { t } = useLanguage();
    const [exportDialogOpen, setExportDialogOpen] = useState(false);
    const [moveDialogOpen, setMoveDialogOpen] = useState(false);
    const [editDialogOpen, setEditDialogOpen] = useState(false);

    return (
        <div className="pb-safe fixed bottom-0 left-0 right-0 z-50 border-t bg-card/95 p-4 shadow-lg backdrop-blur">
            <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1 text-sm text-muted-foreground">
                    <p>{t.notebook.selectedCount.replace("{count}", String(selectedIds.length))}</p>
                    <p className="text-xs">{t.questionSimilarity.selectTwo}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <QuestionSimilarityDialog ids={selectedIds} />
                    <Button
                        variant="outline"
                        onClick={onSelectAll}
                        disabled={deleting}
                    >
                        <ListChecks className="mr-2 h-4 w-4" />
                        {t.notebook.selectAll}
                    </Button>
                    <Button
                        variant="outline"
                        onClick={() => setExportDialogOpen(true)}
                        disabled={selectedIds.length === 0 || deleting}
                    >
                        <FileJson className="mr-2 h-4 w-4" />
                        {t.notebook.exportJson}
                    </Button>
                    <Button
                        variant="outline"
                        onClick={() => setMoveDialogOpen(true)}
                        disabled={selectedIds.length === 0 || deleting}
                    >
                        <ArrowRightLeft className="mr-2 h-4 w-4" />
                        {t.notebook.moveToNotebook}
                    </Button>
                    <Button
                        variant="outline"
                        onClick={() => setEditDialogOpen(true)}
                        disabled={selectedIds.length === 0 || deleting}
                    >
                        <PencilLine className="mr-2 h-4 w-4" />
                        {t.notebook.batchEdit}
                    </Button>
                    <Button variant="outline" onClick={onCancel} disabled={deleting}><X className="mr-2 h-4 w-4" />{t.notebook.cancelSelect}</Button>
                    <Button variant="destructive" onClick={onDelete} disabled={selectedIds.length === 0 || deleting}>
                        <Trash2 className="mr-2 h-4 w-4" />{t.notebook.deleteSelected}
                    </Button>
                </div>
            </div>

            <div className="mx-auto mt-3 max-w-6xl">
                <BatchProgress
                    done={batchState.done}
                    total={batchState.total}
                    running={batchState.running}
                    cancelled={batchState.cancelled}
                    failedCount={batchState.failed.length}
                    onCancel={onCancelBatch}
                    onRetry={onRetryBatch}
                />
            </div>

            <ExportQuestionsDialog
                open={exportDialogOpen}
                onOpenChange={setExportDialogOpen}
                selectedIds={selectedIds}
            />

            <MoveToNotebookDialog
                ids={selectedIds}
                open={moveDialogOpen}
                onOpenChange={setMoveDialogOpen}
                onMoved={onMoved}
                onRefresh={onEdited}
            />

            <BatchEditDialog
                ids={selectedIds}
                open={editDialogOpen}
                onOpenChange={setEditDialogOpen}
                onEdited={onEdited}
            />
        </div>
    );
}
