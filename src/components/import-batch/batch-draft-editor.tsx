"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, Plus, Undo2 } from "lucide-react";
import { ContinuationControls } from "@/components/import-batch/continuation-controls";
import { DraftItemCard } from "@/components/import-batch/draft-item-card";
import { DraftStartBar } from "@/components/import-batch/draft-start-bar";
import { IgnoredContent } from "@/components/import-batch/ignored-content";
import { PageImageOverview } from "@/components/import-batch/page-image-overview";
import { RegionEditorDialog } from "@/components/import-batch/region-editor-dialog";
import { TextFixToolbar } from "@/components/import-batch/text-fix-toolbar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ImportBatchDetail } from "@/lib/import/import-batch-types";
import { applyDraftSourceToAll, isItemReady } from "@/lib/question-split/draft";
import type { BatchDraft, DraftRegion } from "@/lib/question-split/draft";
import { acceptTextFixes, addImageItem, deselectListeningItems, pendingTextFixes, restoreIgnored, selectOnlyMistakeMarked, setAllSelected, updateItem } from "@/lib/question-split/draft-ops";
import { canContinueOnNextPage, useBatchContinuation } from "@/lib/hooks/use-batch-continuation";
import { useDraftTextFix } from "@/lib/hooks/use-draft-text-fix";
import type { DraftSaveState } from "@/lib/hooks/use-import-batch";

interface BatchDraftEditorProps {
    batch: Pick<ImportBatchDetail, "id" | "source" | "subjectId" | "targetSubjectId" | "paperLevel">;
    draft: BatchDraft;
    onEdit: (change: (draft: BatchDraft) => BatchDraft, group?: string) => void;
    onUndo: () => void;
    canUndo: boolean;
    saveState: DraftSaveState;
    /** 图片批次的整页图（含像素尺寸）；文字批次与多页批次为空 */
    image: { url: string; width: number; height: number } | null;
    /** 多页扫描版 PDF 批次的各页图（含像素尺寸，按页码升序）；其他批次为空 */
    pages?: Array<{ page: number; url: string; width: number; height: number }> | null;
    confirmBeforeImport: boolean;
    starting: string | null;
    onStart: () => void;
    onDiscard: () => void;
    /** 解析方式：ai 完整识别；tags 保留草稿答案解析、AI 只补知识点/难度/题型；none 按原样入库（不调用 AI、不计额度），文字批次与带题目文字的扫描版 PDF 批次可用 */
    analysisMode: "ai" | "tags" | "none";
    onAnalysisModeChange: (mode: "ai" | "tags" | "none") => void;
    /** 保存冲突后保留的本页修改：可恢复或放弃 */
    hasConflictCopy?: boolean;
    onRestoreConflict?: () => void;
    onDismissConflict?: () => void;
}

/** 分题预览：摘要、整页原图（图片批次）、题目列表、未计入题目的内容与底部操作栏 */
export function BatchDraftEditor({ batch, draft, onEdit, onUndo, canUndo, saveState, image, pages, confirmBeforeImport, starting, onStart, onDiscard, analysisMode, onAnalysisModeChange, hasConflictCopy, onRestoreConflict, onDismissConflict }: BatchDraftEditorProps) {
    const { t } = useLanguage();
    const source = batch.source;
    // 一次只展开一道题，手机上不会铺满长表单
    const [expanded, setExpanded] = useState<string | null>(null);
    const [highlighted, setHighlighted] = useState<string | null>(null);
    const [regionTarget, setRegionTarget] = useState<{ key: string | null; regions: DraftRegion[] } | null>(null);
    // 带题目文字的扫描版 PDF 批次可像文字批次一样选择解析方式（分题已转写题干，答案可保留）
    const pdfTextDraft = source === "image" && !!pages?.length && draft.items.length > 0 && draft.items.every((item) => item.text.trim().length > 0);

    const ready = draft.items.filter((item) => item.selected && isItemReady(item, source));
    const allSelected = draft.items.length > 0 && draft.items.every((item) => item.selected || !isItemReady(item, source));
    const selectedWithoutRegion = draft.items.filter((item) => item.selected && !isItemReady(item, source)).length;
    const mistakeMarkedReadyCount = draft.items.filter((item) => item.hasMistakeMark && isItemReady(item, source)).length;
    const selectedListeningCount = draft.items.filter((item) => item.isListening && item.selected).length;
    const textFix = useDraftTextFix(batch.id, draft, onEdit);
    const continuation = useBatchContinuation(batch, image?.url ?? null, draft, onEdit);
    const pendingFixes = source === "text" ? pendingTextFixes(draft).length : 0;
    // 批量修正：已选、有文字、还没有待确认建议的题
    const fixTargets = source === "text" ? ready.filter((item) => !(item.fix && item.fix.original === item.text)).map((item) => item.key) : [];

    const hasOverview = Boolean(image || pages?.length);

    const focusItem = (key: string) => {
        setHighlighted(key);
        setExpanded(key);
        document.getElementById(`draft-item-${key}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    };

    return (
        <div className="space-y-4 pb-36 md:pb-24">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-base font-semibold" data-testid="draft-summary">
                    {t.importBatch.detected.replace("{count}", String(draft.items.length))}
                    <span className="mx-2 text-muted-foreground">·</span>
                    {t.importBatch.selected.replace("{count}", String(ready.length))}
                </p>
                <div className="flex items-center gap-1">
                    <span className="mr-2 flex items-center gap-1 text-xs text-muted-foreground" aria-live="polite" data-testid="draft-save-state" data-state={saveState}>
                        {saveState === "saving" && <Loader2 className="h-3 w-3 animate-spin" />}
                        {t.importBatch.save[saveState]}
                    </span>
                    <Button type="button" size="sm" variant="ghost" disabled={!canUndo} onClick={onUndo}>
                        <Undo2 className="mr-1 h-4 w-4" />{t.importBatch.undo}
                    </Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => onEdit((current) => setAllSelected(current, !allSelected, (item) => isItemReady(item, source)))}>
                        {allSelected ? t.importBatch.selectNone : t.importBatch.selectAll}
                    </Button>
                </div>
            </div>

            {(mistakeMarkedReadyCount > 0 || selectedListeningCount > 0) && (
                <div className="flex flex-wrap items-center gap-2" data-testid="draft-quick-filters">
                    {mistakeMarkedReadyCount > 0 && (
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid="draft-select-mistake-only"
                            onClick={() => onEdit((current) => selectOnlyMistakeMarked(current, (item) => isItemReady(item, source)))}
                        >
                            {t.importBatch.selectMistakeMarkedOnly.replace("{count}", String(mistakeMarkedReadyCount))}
                        </Button>
                    )}
                    {selectedListeningCount > 0 && (
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid="draft-deselect-listening"
                            onClick={() => onEdit((current) => deselectListeningItems(current))}
                        >
                            {t.importBatch.deselectListening.replace("{count}", String(selectedListeningCount))}
                        </Button>
                    )}
                </div>
            )}

            {draft.items.length > 0 && (
                <div className="space-y-2 rounded-xl border bg-card p-3">
                    <div className="flex flex-wrap items-end gap-2">
                        <label htmlFor="batch-source" className="min-w-0 flex-1 space-y-1 text-sm">
                            <span className="font-medium">{t.importBatch.batchSource.label}</span>
                            <Input
                                id="batch-source"
                                value={draft.source ?? ""}
                                onChange={(event) => onEdit((current) => ({ ...current, source: event.target.value.trim() || null }), "batch-source")}
                                maxLength={200}
                                placeholder={t.importBatch.batchSource.placeholder}
                            />
                        </label>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => onEdit((current) => applyDraftSourceToAll(current, current.source ?? null))}
                        >
                            {t.importBatch.batchSource.applyAll}
                        </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">{t.importBatch.batchSource.hint}</p>
                </div>
            )}

            {hasConflictCopy && (
                <div className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm" role="status" data-testid="draft-conflict">
                    <p>{t.importBatch.conflictKept}</p>
                    <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" onClick={onRestoreConflict}>{t.importBatch.restoreMine}</Button>
                        <Button type="button" size="sm" variant="ghost" onClick={onDismissConflict}>{t.importBatch.discardMine}</Button>
                    </div>
                </div>
            )}

            {source === "text" && draft.items.length > 0 && (
                <TextFixToolbar
                    targetCount={fixTargets.length}
                    pendingCount={pendingFixes}
                    fixing={textFix.fixing}
                    onFix={() => void textFix.fix(fixTargets)}
                    onAcceptAll={() => onEdit((current) => acceptTextFixes(current))}
                />
            )}

            {draft.warnings.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                    {draft.warnings.map((warning) => (
                        <li key={warning} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t.importBatch.warnings[warning]}</li>
                    ))}
                </ul>
            )}

            <ContinuationControls inputProps={continuation.inputProps} created={continuation.created} />

            <div className={hasOverview ? "space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6" : "space-y-4"}>
                {hasOverview && (
                    <div className="space-y-4 lg:sticky lg:top-4 lg:self-start">
                        {image && (
                            <PageImageOverview imageUrl={image.url} items={draft.items} onSelectItem={focusItem} highlightedKey={highlighted} />
                        )}
                        {pages?.map((page) => (
                            <PageImageOverview key={page.page} imageUrl={page.url} pageNumber={page.page} items={draft.items} onSelectItem={focusItem} highlightedKey={highlighted} />
                        ))}
                    </div>
                )}

                <div className="space-y-3">
                    {draft.items.length === 0 ? (
                        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">{t.importBatch.emptyDraft}</p>
                    ) : (
                        <ol className="space-y-3" data-testid="draft-list">
                            {draft.items.map((item, index) => (
                                <DraftItemCard
                                    key={item.key}
                                    item={item}
                                    index={index}
                                    total={draft.items.length}
                                    source={source}
                                    expanded={expanded === item.key}
                                    onToggleExpand={() => setExpanded((current) => (current === item.key ? null : item.key))}
                                    onEdit={onEdit}
                                    image={image}
                                    pages={pages}
                                    onAdjustRegion={() => setRegionTarget({ key: item.key, regions: item.regions })}
                                    highlighted={highlighted === item.key}
                                    onFixText={source === "text" ? () => void textFix.fix([item.key]) : undefined}
                                    fixing={textFix.fixingKeys.includes(item.key)}
                                    fixBusy={textFix.fixing}
                                    onContinue={image && canContinueOnNextPage(item, index, draft.items.length) ? () => continuation.pick(item.key) : undefined}
                                    continuing={continuation.busyKey === item.key}
                                />
                            ))}
                        </ol>
                    )}

                    {hasOverview && (
                        <Button type="button" variant="outline" size="sm" onClick={() => setRegionTarget({ key: null, regions: [] })}>
                            <Plus className="mr-1 h-4 w-4" />{t.importBatch.addQuestion}
                        </Button>
                    )}
                </div>
            </div>

            <IgnoredContent ignored={draft.ignored} onRestore={(index) => onEdit((current) => restoreIgnored(current, index))} />

            <DraftStartBar
                count={ready.length}
                missingRegions={selectedWithoutRegion}
                pendingFixes={pendingFixes}
                imageQuestions={ready.filter((item) => !!item.image).length}
                confirmBeforeImport={confirmBeforeImport}
                starting={starting}
                onStart={onStart}
                onDiscard={onDiscard}
                source={source}
                allowDraftAnalysis={pdfTextDraft}
                analysisMode={analysisMode}
                onAnalysisModeChange={onAnalysisModeChange}
                hasTargetNotebook={!!batch.targetSubjectId || !!batch.subjectId}
            />

            {(image || pages?.length) && regionTarget && (
                <RegionEditorDialog
                    open
                    imageUrl={image?.url ?? pages![0].url}
                    pages={pages ?? undefined}
                    regions={regionTarget.regions}
                    onClose={() => setRegionTarget(null)}
                    onSave={(regions) => {
                        const key = regionTarget.key;
                        onEdit((current) => (key ? updateItem(current, key, { regions, selected: true }) : addImageItem(current, regions[0])));
                        setRegionTarget(null);
                    }}
                />
            )}
        </div>
    );
}
