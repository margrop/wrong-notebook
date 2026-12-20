"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TagInput } from "@/components/tag-input";
import { GradeSemesterSelect } from "@/components/grade-semester-select";
import { PaperGroupSelect } from "@/components/paper-group-select";
import { BatchProgress } from "@/components/error-list/batch-progress";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { useBatchRunner } from "@/lib/hooks/use-batch-runner";
import { toast } from "@/lib/feedback";
import { getApiErrorMessage } from "@/lib/error-message";
import { frontendLogger } from "@/lib/frontend-logger";
import type { BatchChunkResult, BatchRunSummary } from "@/lib/error-list/batch-operation";
import type { MasteryStatus } from "@/lib/mastery-status";

interface BatchEditDialogProps {
    ids: string[];
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** 修改成功后由列表刷新卡片 */
    onEdited: () => void;
}

/** 多选栏的「批量编辑」对话框：勾选要修改的字段后统一设置来源、年级学期或知识点标签 */
export function BatchEditDialog({ ids, open, onOpenChange, onEdited }: BatchEditDialogProps) {
    const { t } = useLanguage();
    const [changeSource, setChangeSource] = useState(false);
    const [source, setSource] = useState("");
    const [changeGrade, setChangeGrade] = useState(false);
    const [gradeSemester, setGradeSemester] = useState("");
    const [changePaperLevel, setChangePaperLevel] = useState(false);
    const [paperLevel, setPaperLevel] = useState("");
    const [changeTags, setChangeTags] = useState(false);
    const [tags, setTags] = useState<string[]>([]);
    const [changeMasteryStatus, setChangeMasteryStatus] = useState(false);
    const [masteryStatus, setMasteryStatus] = useState<MasteryStatus>("reviewing");
    const runner = useBatchRunner();
    const saving = runner.state.running;

    const resetFields = () => {
        setChangeSource(false);
        setChangeGrade(false);
        setChangePaperLevel(false);
        setChangeTags(false);
        setChangeMasteryStatus(false);
        setSource("");
        setGradeSemester("");
        setPaperLevel("");
        setTags([]);
        setMasteryStatus("reviewing");
    };

    /** 汇总结果：失败或取消时保留对话框与进度，便于重试；全部成功才关闭 */
    const finish = (summary: BatchRunSummary) => {
        onEdited();
        if (summary.cancelled) {
            toast.info(t.notebook.batchCancelled);
            return;
        }
        if (summary.failed.length > 0) {
            toast.warning(t.notebook.batchUpdatePartial
                .replace("{updated}", String(summary.updated))
                .replace("{failed}", String(summary.failed.length)));
            return;
        }
        toast.success(t.notebook.batchEditSuccess.replace("{count}", String(summary.updated)));
        resetFields();
        runner.reset();
        onOpenChange(false);
    };

    const handleSave = async () => {
        if (!changeSource && !changeGrade && !changePaperLevel && !changeTags && !changeMasteryStatus) {
            toast.error(t.notebook.batchEditNothing);
            return;
        }
        const body = {
            ...(changeSource ? { source: source.trim() || null } : {}),
            ...(changeGrade ? { gradeSemester: gradeSemester || null } : {}),
            ...(changePaperLevel ? { paperLevel: paperLevel || null } : {}),
            ...(changeTags ? { knowledgePoints: tags } : {}),
            ...(changeMasteryStatus ? { masteryStatus } : {}),
        };
        try {
            const summary = await runner.run(ids, (chunk, signal) => apiClient.post<BatchChunkResult>(
                "/api/error-items/batch-update",
                { ids: chunk, ...body },
                { signal },
            ));
            finish(summary);
        } catch (error) {
            frontendLogger.error('[BatchEditDialog]', 'Batch edit failed', { error });
            toast.error(getApiErrorMessage(error) || t.notebook.batchEditFailed);
        }
    };

    const handleRetry = async () => {
        try {
            const summary = await runner.retry();
            if (summary) finish(summary);
        } catch (error) {
            frontendLogger.error('[BatchEditDialog]', 'Batch edit retry failed', { error });
            toast.error(getApiErrorMessage(error) || t.notebook.batchEditFailed);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t.notebook.batchEditTitle.replace("{count}", String(ids.length))}</DialogTitle>
                    <DialogDescription>{t.notebook.batchEditDescription}</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <Checkbox checked={changeMasteryStatus} onCheckedChange={(checked) => setChangeMasteryStatus(checked === true)} />
                            {t.notebook.batchEditMasteryStatus}
                        </label>
                        <Select
                            value={masteryStatus}
                            onValueChange={(value) => setMasteryStatus(value as MasteryStatus)}
                            disabled={!changeMasteryStatus || saving}
                        >
                            <SelectTrigger id="batch-edit-mastery-status">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="new">{t.notebook.review}</SelectItem>
                                <SelectItem value="reviewing">{t.notebook.reviewing}</SelectItem>
                                <SelectItem value="mastered">{t.notebook.mastered}</SelectItem>
                            </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">{t.notebook.batchEditMasteryStatusHint}</p>
                    </div>
                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <Checkbox checked={changeSource} onCheckedChange={(checked) => setChangeSource(checked === true)} />
                            {t.notebook.batchEditSource}
                        </label>
                        <Input
                            value={source}
                            onChange={(event) => setSource(event.target.value)}
                            disabled={!changeSource || saving}
                            maxLength={200}
                            placeholder={t.notebook.batchEditSourcePlaceholder}
                        />
                    </div>
                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <Checkbox checked={changeGrade} onCheckedChange={(checked) => setChangeGrade(checked === true)} />
                            {t.notebook.batchEditGrade}
                        </label>
                        <GradeSemesterSelect
                            id="batch-edit-grade-semester"
                            value={gradeSemester}
                            onChange={setGradeSemester}
                            disabled={!changeGrade || saving}
                        />
                    </div>
                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <Checkbox checked={changePaperLevel} onCheckedChange={(checked) => setChangePaperLevel(checked === true)} />
                            {t.notebook.batchEditPaperLevel}
                        </label>
                        <PaperGroupSelect
                            value={paperLevel}
                            onChange={setPaperLevel}
                            disabled={!changePaperLevel || saving}
                            allowUnspecified
                        />
                    </div>
                    <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <Checkbox checked={changeTags} onCheckedChange={(checked) => setChangeTags(checked === true)} />
                            {t.notebook.batchEditTags}
                        </label>
                        <TagInput
                            value={tags}
                            onChange={setTags}
                            placeholder={t.notebook.batchEditTagsPlaceholder}
                            className={changeTags ? "" : "pointer-events-none opacity-50"}
                        />
                        <p className="text-xs text-muted-foreground">{t.notebook.batchEditTagsHint}</p>
                    </div>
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
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
                        {t.common.cancel}
                    </Button>
                    <Button onClick={handleSave} disabled={saving || (!changeSource && !changeGrade && !changePaperLevel && !changeTags && !changeMasteryStatus)}>
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        {saving ? t.notebook.batchEditSaving : t.notebook.batchEditConfirm}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
