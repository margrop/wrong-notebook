"use client";

import { useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { buildErrorListParams } from "@/lib/error-list/error-list-filters";
import { useBatchRunner } from "@/lib/hooks/use-batch-runner";
import type { BatchRunnerState } from "@/lib/hooks/use-batch-runner";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import type { ErrorListFilters } from "@/lib/error-list/error-list-filters";
import type { BatchChunkResult, BatchRunSummary } from "@/lib/error-list/batch-operation";

interface UseErrorListBatchOptions {
    /** 当前列表筛选，全选时按同一条件取 id */
    filters: ErrorListFilters;
    /** 刷新当前页列表 */
    fetchItems: () => Promise<void>;
}

/**
 * 错题列表多选与批量操作：选择模式、选中集合、批量删除/重试/取消、全选，
 * 以及移动/编辑后的刷新回调。
 */
export function useErrorListBatch({ filters, fetchItems }: UseErrorListBatchOptions) {
    const { t } = useLanguage();
    const [isSelectMode, setIsSelectMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const deleteRunner = useBatchRunner();

    const toggleSelectMode = () => {
        setIsSelectMode(!isSelectMode);
        setSelectedIds(new Set());
    };

    const toggleSelectItem = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    /** 删除结果：失败项保留选中以便重试；全部成功才退出多选 */
    const finishBatchDelete = (summary: BatchRunSummary) => {
        fetchItems();
        if (summary.cancelled) {
            toast.info(t.notebook.batchCancelled);
            setSelectedIds(new Set(summary.failed));
            return;
        }
        if (summary.failed.length > 0) {
            toast.warning(t.notebook.batchDeletePartial
                .replace("{deleted}", String(summary.deleted))
                .replace("{failed}", String(summary.failed.length)));
            setSelectedIds(new Set(summary.failed));
            return;
        }
        toast.success(t.notebook?.batchDeleteSuccess || "Deleted successfully");
        setIsSelectMode(false);
        setSelectedIds(new Set());
        deleteRunner.reset();
    };

    const handleBatchDelete = async () => {
        if (selectedIds.size === 0) return;

        const confirmMsg = (t.notebook?.confirmBatchDelete || "Delete {count} items?").replace("{count}", selectedIds.size.toString());
        if (!(await confirmDialog(confirmMsg, { destructive: true }))) return;

        try {
            const summary = await deleteRunner.run(Array.from(selectedIds), (chunk, signal) => apiClient.post<BatchChunkResult>(
                "/api/error-items/batch-delete",
                { ids: chunk },
                { signal },
            ));
            finishBatchDelete(summary);
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Batch delete failed', { error });
            toast.error(t.common?.messages?.deleteFailed || "Delete failed");
        }
    };

    const handleDeleteRetry = async () => {
        try {
            const summary = await deleteRunner.retry();
            if (summary) finishBatchDelete(summary);
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Batch delete retry failed', { error });
            toast.error(t.common?.messages?.deleteFailed || "Delete failed");
        }
    };

    /** 全选当前筛选结果：只取 id，选中后可跨页批量编辑、移动、删除或导出 */
    const handleSelectAll = async () => {
        try {
            const params = buildErrorListParams(filters);
            params.append("idsOnly", "true");
            const response = await apiClient.get<{ ids: string[]; total: number; truncated: boolean }>(
                `/api/error-items/list?${params.toString()}`,
            );
            setSelectedIds(new Set(response.ids));
            toast.success(t.notebook.selectAllSuccess.replace("{count}", String(response.ids.length)));
            if (response.truncated) {
                toast.warning(t.notebook.selectAllTruncated.replace("{count}", String(response.ids.length)));
            }
        } catch (error) {
            frontendLogger.error('[ErrorList]', 'Select all failed', { error });
            toast.error(t.notebook.selectAllFailed);
        }
    };

    const handleBatchMoved = () => {
        setIsSelectMode(false);
        setSelectedIds(new Set());
        fetchItems();
    };

    /** 批量编辑后刷新卡片；保留选中状态，方便继续修改另一字段 */
    const handleBatchEdited = () => {
        fetchItems();
    };

    return {
        isSelectMode,
        selectedIds,
        deleteRunner,
        toggleSelectMode,
        toggleSelectItem,
        handleBatchDelete,
        handleDeleteRetry,
        handleSelectAll,
        handleBatchMoved,
        handleBatchEdited,
    };
}

/** 多选与批量操作 Hook 返回的选择状态与操作 */
export interface UseErrorListBatchResult {
    isSelectMode: boolean;
    selectedIds: Set<string>;
    deleteRunner: {
        state: BatchRunnerState;
        cancel: () => void;
    };
    toggleSelectMode: () => void;
    toggleSelectItem: (id: string) => void;
    handleBatchDelete: () => Promise<void>;
    handleDeleteRetry: () => Promise<void>;
    handleSelectAll: () => Promise<void>;
    handleBatchMoved: () => void;
    handleBatchEdited: () => void;
}
