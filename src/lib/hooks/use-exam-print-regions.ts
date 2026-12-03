"use client";

import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { apiClient } from "@/lib/api-client";
import {
    A4_PRINT_CONTENT_HEIGHT_PX,
    A4_PRINT_CONTENT_WIDTH_PX,
    computeQuestionPrintRegions,
    serializePrintRegions,
    splitQuestionPrintRegion,
} from "@/lib/exam/exam-regions";
import type { PrintRegionFragment } from "@/lib/exam/exam-regions";
import { frontendLogger } from "@/lib/frontend-logger";
import { loadAllImages } from "@/lib/print/print-images";

export interface MeasuredQuestionPrintRegions {
    questionId: string;
    fragments: PrintRegionFragment[];
    /** 本题定位二维码在打印版面中的矩形（通常一页一个），拍照批改据此换算锚点比例 */
    markers: PrintRegionFragment[];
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
        return Array.from(clone.querySelectorAll<HTMLElement>(".exam-question[data-question-id]"))
            .map((element) => {
                const questionId = element.dataset.questionId ?? "";
                const rect = element.getBoundingClientRect();
                const markerElement = element.querySelector<HTMLElement>(".exam-qr-marker");
                const markerRect = markerElement?.getBoundingClientRect();
                const fragments = computeQuestionPrintRegions([{
                    questionId,
                    top: rect.top - base.top,
                    left: rect.left - base.left,
                    width: rect.width,
                    height: rect.height,
                }], widthPx, pageHeightPx)[0]?.fragments ?? [];
                const markers = markerRect
                    ? splitQuestionPrintRegion({
                        questionId,
                        top: markerRect.top - base.top,
                        left: markerRect.left - base.left,
                        width: markerRect.width,
                        height: markerRect.height,
                    }, widthPx, pageHeightPx)
                    : [];
                return { questionId, fragments, markers };
            })
            .filter((measured) => measured.questionId);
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
    /** 试卷题目已保存的二维码位置 JSON，与区域一起跳过未变化的写入 */
    existingMarkers: Map<string, string | null>;
}

/** 打印稿渲染后测量每题区域与二维码位置并保存到试卷题目；同一版面只写变化的题 */
export function useExamPrintRegions({ paperId, sheetRef, enabled, layoutKey, existingRegions, existingMarkers }: UseExamPrintRegionsArgs): void {
    const latestRegions = useRef(existingRegions);
    const latestMarkers = useRef(existingMarkers);
    useEffect(() => {
        latestRegions.current = existingRegions;
    }, [existingRegions]);
    useEffect(() => {
        latestMarkers.current = existingMarkers;
    }, [existingMarkers]);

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
                    const changed = measured.filter(({ questionId, fragments, markers }) =>
                        serializePrintRegions(fragments) !== (latestRegions.current.get(questionId) ?? null)
                        || serializePrintRegions(markers) !== (latestMarkers.current.get(questionId) ?? null));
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
