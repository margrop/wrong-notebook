"use client";

import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { apiClient } from "@/lib/api-client";
import {
    A4_PRINT_CONTENT_HEIGHT_PX,
    A4_PRINT_CONTENT_WIDTH_PX,
    computeQuestionPrintRegions,
    serializePrintRegions,
} from "@/lib/exam/exam-regions";
import type { PrintRegionFragment } from "@/lib/exam/exam-regions";
import { frontendLogger } from "@/lib/frontend-logger";
import { loadAllImages } from "@/lib/print/print-images";

export interface MeasuredQuestionPrintRegions {
    questionId: string;
    fragments: PrintRegionFragment[];
}

/**
 * 按打印版面测量每道题的区域：克隆打印稿并按 A4 正文宽度排版，
 * 移除只在屏幕上显示的控件，避免屏幕宽度与打印宽度不一致导致坐标偏差。
 */
export async function measureExamPrintRegions(
    root: HTMLElement,
    options: { widthPx?: number; pageHeightPx?: number; imageTimeoutMs?: number } = {},
): Promise<MeasuredQuestionPrintRegions[]> {
    if (typeof document === "undefined") return [];
    const widthPx = options.widthPx ?? A4_PRINT_CONTENT_WIDTH_PX;
    const pageHeightPx = options.pageHeightPx ?? A4_PRINT_CONTENT_HEIGHT_PX;

    const clone = root.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".figure-scale-editor-controls, .answer-space-controls, .print\\:hidden")
        .forEach((element) => element.remove());
    clone.style.maxWidth = "none";
    clone.style.width = `${widthPx}px`;
    clone.style.margin = "0";
    clone.style.padding = "0";
    clone.style.position = "fixed";
    clone.style.top = "0";
    clone.style.left = "-100000px";
    clone.style.visibility = "hidden";
    clone.style.pointerEvents = "none";
    clone.setAttribute("aria-hidden", "true");
    document.body.appendChild(clone);

    try {
        // 配图加载完成前图片高度为 0，会让题目区域偏小；复用浏览器缓存后等待很快结束
        await loadAllImages(clone, { timeoutMs: options.imageTimeoutMs ?? 5_000 });
        const base = clone.getBoundingClientRect();
        const rects = Array.from(clone.querySelectorAll<HTMLElement>(".exam-question[data-question-id]"))
            .map((element) => {
                const rect = element.getBoundingClientRect();
                return {
                    questionId: element.dataset.questionId ?? "",
                    top: rect.top - base.top,
                    left: rect.left - base.left,
                    width: rect.width,
                    height: rect.height,
                };
            })
            .filter((rect) => rect.questionId);
        return computeQuestionPrintRegions(rects, widthPx, pageHeightPx);
    } finally {
        clone.remove();
    }
}

interface UseExamPrintRegionsArgs {
    paperId: string | undefined;
    sheetRef: RefObject<HTMLDivElement | null>;
    /** 关闭定位二维码时不测量，也不写库 */
    enabled: boolean;
    /** 影响打印版面的布局键；变化时重新测量 */
    layoutKey: string;
    /** 试卷题目已保存的区域 JSON，用于跳过未变化的写入 */
    existingRegions: Map<string, string | null>;
}

/** 打印稿渲染后测量每题区域并保存到试卷题目；同一版面只写变化的题 */
export function useExamPrintRegions({ paperId, sheetRef, enabled, layoutKey, existingRegions }: UseExamPrintRegionsArgs): void {
    const latestRegions = useRef(existingRegions);
    useEffect(() => {
        latestRegions.current = existingRegions;
    }, [existingRegions]);

    useEffect(() => {
        if (!enabled || !paperId) return;
        const root = sheetRef.current;
        if (!root) return;
        let cancelled = false;
        // 等待本帧渲染完成后再克隆，避免读到旧版面的题高
        const timer = setTimeout(() => {
            void (async () => {
                try {
                    const measured = await measureExamPrintRegions(root);
                    if (cancelled) return;
                    const changed = measured.filter(({ questionId, fragments }) =>
                        serializePrintRegions(fragments) !== (latestRegions.current.get(questionId) ?? null));
                    if (changed.length === 0) return;
                    await apiClient.patch(`/api/exams/${paperId}`, { printRegions: changed });
                } catch (error) {
                    if (!cancelled) frontendLogger.error("[ExamPrint]", "Failed to save print regions", { error });
                }
            })();
        }, 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [paperId, enabled, layoutKey, sheetRef]);
}
