"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent, RefObject } from "react";
import { applyEraseStrokes, shouldIgnoreEraseTouch } from "@/lib/image-crop";
import type { ErasePoint, EraseStroke } from "@/lib/image-crop";
import type { CropMode } from "@/lib/ui-preferences";

// 擦除画笔按屏幕像素定义，涂抹时换算为相对图片宽度的半径，缩放后仍保持手感一致
export const BRUSH_SIZES = [
    { key: "thin", pixels: 3 },
    { key: "medium", pixels: 7 },
    { key: "thick", pixels: 14 },
] as const;
export type BrushSize = (typeof BRUSH_SIZES)[number]["key"];

interface UseCropEraseOptions {
    imageSrc: string;
    eraseEnabled: boolean;
    mode: CropMode;
    /** 图片加载计数，每次加载后触发预览重绘 */
    imageReady: number;
    zoom: number;
    /** 未缩放时图片的适应高度，影响图片显示尺寸 */
    fitMaxHeight: CSSProperties["maxHeight"];
    /** 显示裁剪框的图片元素，预览画布按它的显示尺寸绘制 */
    imageRef: RefObject<HTMLImageElement | null>;
}

/**
 * 擦除做题痕迹：笔画与图片绑定（换图后清空），坐标相对整张图片；
 * 预览画布按图片显示尺寸重绘，缩放后坐标仍按图片宽高归一化。
 * 手写笔优先：出现 pen 后忽略掌压 touch，同一时刻只跟踪一个活动指针。
 */
export function useCropErase({ imageSrc, eraseEnabled, mode, imageReady, zoom, fitMaxHeight, imageRef }: UseCropEraseOptions) {
    const [eraseState, setEraseState] = useState<{ src: string; strokes: EraseStroke[] }>({ src: imageSrc, strokes: [] });
    const strokes = useMemo(() => (eraseState.src === imageSrc ? eraseState.strokes : []), [eraseState, imageSrc]);
    const setStrokes = (next: EraseStroke[] | ((current: EraseStroke[]) => EraseStroke[])) =>
        setEraseState((current) => ({ src: imageSrc, strokes: typeof next === "function" ? next(current.strokes) : next }));
    const [erasing, setErasing] = useState(false);
    const [brushSize, setBrushSize] = useState<BrushSize>("medium");
    const eraseCanvasRef = useRef<HTMLCanvasElement>(null);
    const strokeIndexRef = useRef<number | null>(null);
    const penPreferredRef = useRef(false);
    const activePointerRef = useRef<number | null>(null);
    const activePointerTypeRef = useRef<string | null>(null);

    // 预览画布按显示尺寸重绘擦除笔画；缩放或换图后坐标仍按图片宽高归一化
    useEffect(() => {
        if (!eraseEnabled || mode === "multi") return;
        const canvas = eraseCanvasRef.current;
        const image = imageRef.current;
        if (!canvas || !image || image.clientWidth === 0) return;
        canvas.width = image.clientWidth;
        canvas.height = image.clientHeight;
        const context = canvas.getContext("2d");
        if (!context) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        applyEraseStrokes(context, strokes, { width: canvas.width, height: canvas.height },
            { sx: 0, sy: 0, sw: canvas.width, sh: canvas.height }, { width: canvas.width, height: canvas.height });
    }, [eraseEnabled, mode, strokes, imageReady, zoom, imageSrc, fitMaxHeight, imageRef]);

    const resetPointerState = useCallback(() => {
        strokeIndexRef.current = null;
        penPreferredRef.current = false;
        activePointerRef.current = null;
        activePointerTypeRef.current = null;
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 换图时重置擦除开关，避免沿用到下一张图片
        setErasing(false);
        resetPointerState();
    }, [imageSrc, resetPointerState]);

    /** 切换擦除画笔开关，同时丢弃未完成的指针跟踪 */
    const toggleErasing = () => {
        setErasing((value) => !value);
        resetPointerState();
    };

    const brushPixels = BRUSH_SIZES.find((size) => size.key === brushSize)?.pixels ?? 7;

    const erasePoint = (event: PointerEvent<HTMLCanvasElement>): ErasePoint => {
        const rect = eraseCanvasRef.current!.getBoundingClientRect();
        return {
            x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
            y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
        };
    };

    const handleEraseDown = (event: PointerEvent<HTMLCanvasElement>) => {
        if (!erasing || event.button !== 0) return;
        if (event.pointerType === "pen") penPreferredRef.current = true;
        if (shouldIgnoreEraseTouch(event.pointerType, penPreferredRef.current)) return;
        if (activePointerRef.current !== null) {
            // 手掌先落下时，手写笔落下后接管当前笔画；其余同时触发的指针直接忽略
            if (event.pointerType === "pen" && activePointerTypeRef.current === "touch") {
                strokeIndexRef.current = null;
                activePointerRef.current = null;
            } else return;
        }
        event.preventDefault();
        eraseCanvasRef.current?.setPointerCapture(event.pointerId);
        activePointerRef.current = event.pointerId;
        activePointerTypeRef.current = event.pointerType;
        const canvas = eraseCanvasRef.current;
        strokeIndexRef.current = strokes.length;
        setStrokes([...strokes, { points: [erasePoint(event)], radius: canvas ? brushPixels / canvas.clientWidth : 0.006 }]);
    };

    const handleEraseMove = (event: PointerEvent<HTMLCanvasElement>) => {
        const index = strokeIndexRef.current;
        if (index === null || activePointerRef.current !== event.pointerId) return;
        if (event.pointerType === "pen") penPreferredRef.current = true;
        const point = erasePoint(event);
        setStrokes((current) => current.map((stroke, i) => {
            if (i !== index) return stroke;
            const last = stroke.points[stroke.points.length - 1];
            if (last && Math.abs(last.x - point.x) < 0.0005 && Math.abs(last.y - point.y) < 0.0005) return stroke;
            return { ...stroke, points: [...stroke.points, point] };
        }));
    };

    const handleEraseUp = (event: PointerEvent<HTMLCanvasElement>) => {
        if (activePointerRef.current !== event.pointerId) return;
        strokeIndexRef.current = null;
        activePointerRef.current = null;
        activePointerTypeRef.current = null;
    };

    return {
        strokes,
        setStrokes,
        erasing,
        setErasing,
        toggleErasing,
        brushSize,
        setBrushSize,
        eraseCanvasRef,
        handleEraseDown,
        handleEraseMove,
        handleEraseUp,
    };
}
