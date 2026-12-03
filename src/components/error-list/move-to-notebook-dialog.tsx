"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NotebookSelector } from "@/components/notebook-selector";
import { BatchProgress } from "@/components/error-list/batch-progress";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { useBatchRunner } from "@/lib/hooks/use-batch-runner";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import type { BatchChunkResult, BatchRunSummary } from "@/lib/error-list/batch-operation";

interface MoveToNotebookDialogProps {
    ids: string[];
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** 移动成功后由列表退出多选模式并刷新 */
    onMoved: () => void;
    /** 部分失败或取消时只刷新卡片，保留选中与进度以便重试 */
    onRefresh: () => void;
}

/** 多选栏的「移动到错题本」对话框：选目标错题本后按批移动，标签保持不变 */
export function MoveToNotebookDialog({ ids, open, onOpenChange, onMoved, onRefresh }: MoveToNotebookDialogProps) {
    const { t } = useLanguage();
    const [subjectId, setSubjectId] = useState("");
    const runner = useBatchRunner();
    const moving = runner.state.running;

    const finish = (summary: BatchRunSummary) => {
        if (summary.cancelled) {
            onRefresh();
            toast.info(t.notebook.batchCancelled);
            return;
        }
        if (summary.failed.length > 0) {
            onRefresh();
            toast.warning(t.notebook.batchMovePartial
                .replace("{moved}", String(summary.moved))
                .replace("{failed}", String(summary.failed.length)));
            return;
        }
        toast.success(t.notebook.moveSuccess.replace("{count}", String(summary.moved)));
        setSubjectId("");
        runner.reset();
        onOpenChange(false);
        onMoved();
    };

    const handleMove = async () => {
        if (!subjectId) return;
        try {
            const summary = await runner.run(ids, (chunk, signal) => apiClient.post<BatchChunkResult>(
                "/api/error-items/batch-move",
                { ids: chunk, subjectId },
                { signal },
            ));
            finish(summary);
        } catch (error) {
            frontendLogger.error('[MoveToNotebookDialog]', 'Batch move failed', { error });
            toast.error(t.notebook.moveFailed);
        }
    };

    const handleRetry = async () => {
        try {
            const summary = await runner.retry();
            if (summary) finish(summary);
        } catch (error) {
            frontendLogger.error('[MoveToNotebookDialog]', 'Batch move retry failed', { error });
            toast.error(t.notebook.moveFailed);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t.notebook.moveDialogTitle}</DialogTitle>
                    <DialogDescription>
                        {t.notebook.moveDialogDescription.replace("{count}", String(ids.length))}
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-2 py-4">
                    <label className="text-sm text-muted-foreground">{t.notebook.moveTargetLabel}</label>
                    <NotebookSelector value={subjectId || undefined} onChange={setSubjectId} />
                    <BatchProgress
                        done={runner.state.done}
                        total={runner.state.total}
                        running={runner.state.running}
                        cancelled={runner.state.cancelled}
                        failedCount={runner.state.failed.length}
                        onCancel={runner.cancel}
                        onRetry={handleRetry}
                    />
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={moving}>
                        {t.common.cancel}
                    </Button>
                    <Button onClick={handleMove} disabled={!subjectId || moving}>
                        {moving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        {moving ? t.notebook.moving : t.notebook.moveConfirm}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
