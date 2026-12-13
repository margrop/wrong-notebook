"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, FileJson, ListChecks, MoreHorizontal, PencilLine, Printer, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BatchEditDialog } from "@/components/error-list/batch-edit-dialog";
import { BatchProgress } from "@/components/error-list/batch-progress";
import { ExportQuestionsDialog } from "@/components/error-list/export-questions-dialog";
import { MoveToNotebookDialog } from "@/components/error-list/move-to-notebook-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { QuestionSimilarityDialog } from "@/components/question-similarity-dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { savePrintSelection } from "@/lib/print/print-preview-selection";
import type { BatchRunnerState } from "@/lib/hooks/use-batch-runner";

interface ErrorListSelectionBarProps {
    selectedIds: string[];
    deleting: boolean;
    onCancel: () => void;
    /** 仅所有者或管理员可批量删除 */
    canDelete: boolean;
    onDelete: () => void;
    /** 批量移动成功后由列表退出多选模式并刷新 */
    onMoved: () => void;
    /** 批量编辑成功后由列表刷新卡片，选中状态保留 */
    onEdited: () => void;
    /** 全选当前筛选结果（跨页批量操作） */
    onSelectAll: () => void;
    /** 学生极简模式：仅保留多选打印与基础选择，隐藏批量整理操作 */
    simpleMode?: boolean;
    /** 批量删除的进度与失败重试状态 */
    batchState: BatchRunnerState;
    onCancelBatch: () => void;
    onRetryBatch: () => void;
}

export function ErrorListSelectionBar({
    selectedIds,
    deleting,
    onCancel,
    canDelete,
    onDelete,
    onMoved,
    onEdited,
    onSelectAll,
    simpleMode = false,
    batchState,
    onCancelBatch,
    onRetryBatch,
}: ErrorListSelectionBarProps) {
    const { t } = useLanguage();
    const router = useRouter();
    const [exportDialogOpen, setExportDialogOpen] = useState(false);
    const [moveDialogOpen, setMoveDialogOpen] = useState(false);
    const [editDialogOpen, setEditDialogOpen] = useState(false);

    const handlePrintSelected = () => {
        if (selectedIds.length === 0) return;
        const token = savePrintSelection(selectedIds);
        if (token) {
            router.push(`/print-preview?selection=${encodeURIComponent(token)}`);
            return;
        }
        router.push(`/print-preview?ids=${encodeURIComponent(selectedIds.join(","))}`);
    };

    return (
        <div data-testid="error-list-selection-bar" className="pb-safe fixed bottom-0 left-0 right-0 z-50 border-t bg-card/95 p-3 shadow-lg backdrop-blur sm:p-4">
            <div className="mx-auto flex max-w-6xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <div className="space-y-1 text-sm text-muted-foreground">
                    <p>{t.notebook.selectedCount.replace("{count}", String(selectedIds.length))}</p>
                    <p className="hidden text-xs sm:block">{t.questionSimilarity.selectTwo}</p>
                </div>
                <div className="hidden flex-wrap gap-2 sm:flex">
                    {!simpleMode && <QuestionSimilarityDialog ids={selectedIds} />}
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
                        onClick={handlePrintSelected}
                        disabled={selectedIds.length === 0 || deleting}
                    >
                        <Printer className="mr-2 h-4 w-4" />
                        {t.notebook.printSelected}
                    </Button>
                    {!simpleMode && (
                        <>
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
                        </>
                    )}
                    <Button variant="outline" onClick={onCancel} disabled={deleting}><X className="mr-2 h-4 w-4" />{t.notebook.cancelSelect}</Button>
                    {canDelete && !simpleMode && (
                        <Button variant="destructive" onClick={onDelete} disabled={selectedIds.length === 0 || deleting}>
                            <Trash2 className="mr-2 h-4 w-4" />{t.notebook.deleteSelected}
                        </Button>
                    )}
                </div>

                {/* 手机端直接展示「打印所选」与全选，导出/移动/批量编辑收进「更多」，保持单行不遮挡列表 */}
                <div className="flex items-center gap-1.5 sm:hidden">
                    <Button
                        variant="default"
                        size="sm"
                        className="h-9 shrink-0 gap-1.5 px-2.5 text-xs"
                        onClick={handlePrintSelected}
                        disabled={selectedIds.length === 0 || deleting}
                        data-testid="mobile-print-selected"
                    >
                        <Printer className="h-4 w-4" />
                        <span>{t.notebook.printSelected}</span>
                    </Button>
                    {!simpleMode && <QuestionSimilarityDialog ids={selectedIds} compact />}
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-9 w-9 shrink-0 p-0"
                        onClick={onSelectAll}
                        disabled={deleting}
                        aria-label={t.notebook.selectAll}
                        title={t.notebook.selectAll}
                    >
                        <ListChecks className="h-4 w-4" />
                    </Button>
                    {!simpleMode && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-9 w-9 shrink-0 p-0"
                                    aria-label={t.notebook.moreActions}
                                    title={t.notebook.moreActions}
                                >
                                    <MoreHorizontal className="h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" side="top" className="w-52">
                                <DropdownMenuItem
                                    onClick={() => setExportDialogOpen(true)}
                                    disabled={selectedIds.length === 0 || deleting}
                                >
                                    <FileJson className="mr-2 h-4 w-4" />
                                    {t.notebook.exportJson}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => setMoveDialogOpen(true)}
                                    disabled={selectedIds.length === 0 || deleting}
                                >
                                    <ArrowRightLeft className="mr-2 h-4 w-4" />
                                    {t.notebook.moveToNotebook}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => setEditDialogOpen(true)}
                                    disabled={selectedIds.length === 0 || deleting}
                                >
                                    <PencilLine className="mr-2 h-4 w-4" />
                                    {t.notebook.batchEdit}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                    <Button
                        variant="outline"
                        size="sm"
                        className="ml-auto h-9 w-9 shrink-0 p-0"
                        onClick={onCancel}
                        disabled={deleting}
                        aria-label={t.notebook.cancelSelect}
                        title={t.notebook.cancelSelect}
                    >
                        <X className="h-4 w-4" />
                    </Button>
                    {canDelete && !simpleMode && (
                        <Button
                            variant="destructive"
                            size="sm"
                            className="h-9 w-9 shrink-0 p-0"
                            onClick={onDelete}
                            disabled={selectedIds.length === 0 || deleting}
                            aria-label={t.notebook.deleteSelected}
                            title={t.notebook.deleteSelected}
                        >
                            <Trash2 className="h-4 w-4" />
                        </Button>
                    )}
                </div>
            </div>

            <div className="mx-auto mt-2 max-w-6xl sm:mt-3">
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
