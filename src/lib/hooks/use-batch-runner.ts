"use client";

import { useCallback, useRef, useState } from "react";
import { runBatchChunks } from "@/lib/error-list/batch-operation";
import type { BatchChunkResult, BatchRunSummary } from "@/lib/error-list/batch-operation";

/** 界面用分批操作状态 */
export interface BatchRunnerState {
    running: boolean;
    done: number;
    total: number;
    failed: string[];
    cancelled: boolean;
}

export type BatchTask = (chunk: string[], signal?: AbortSignal) => Promise<BatchChunkResult>;

const IDLE_STATE: BatchRunnerState = { running: false, done: 0, total: 0, failed: [], cancelled: false };

/**
 * 分批提交大量 id：跟踪进度、支持取消与失败重试。
 * 返回的 Promise 汇总各批结果；取消时保留已完成批次。
 */
export function useBatchRunner() {
    const [state, setState] = useState<BatchRunnerState>(IDLE_STATE);
    const abortRef = useRef<AbortController | null>(null);
    const taskRef = useRef<BatchTask | null>(null);

    const run = useCallback(async (ids: string[], task: BatchTask): Promise<BatchRunSummary> => {
        taskRef.current = task;
        const controller = new AbortController();
        abortRef.current = controller;
        setState({ running: true, done: 0, total: ids.length, failed: [], cancelled: false });
        try {
            const summary = await runBatchChunks(ids, (chunk, signal) => task(chunk, signal), {
                signal: controller.signal,
                onProgress: (progress) => {
                    setState({ running: true, done: progress.done, total: progress.total, failed: progress.failed, cancelled: false });
                },
            });
            setState({ running: false, done: summary.done, total: summary.total, failed: summary.failed, cancelled: summary.cancelled });
            return summary;
        } finally {
            abortRef.current = null;
        }
    }, []);

    /** 取消后不再提交下一批，已完成的批次保留 */
    const cancel = useCallback(() => {
        abortRef.current?.abort();
    }, []);

    /** 只重试上一轮失败的 id */
    const retry = useCallback(async (): Promise<BatchRunSummary | null> => {
        const task = taskRef.current;
        if (!task || state.failed.length === 0) return null;
        return run(state.failed, task);
    }, [run, state.failed]);

    const reset = useCallback(() => {
        taskRef.current = null;
        setState(IDLE_STATE);
    }, []);

    return { state, run, cancel, retry, reset };
}
