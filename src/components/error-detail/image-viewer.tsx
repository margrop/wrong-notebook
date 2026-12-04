"use client";

import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import { useLanguage } from "@/contexts/LanguageContext";

interface ImageViewerProps {
    src: string | null;
    onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

/** 全屏查看图片：固定安全区关闭按钮、锁定底层滚动、Esc 关闭、双击/滚轮/拖动缩放查看细节 */
export function ImageViewer({ src, onClose }: ImageViewerProps) {
    const { t } = useLanguage();
    const [zoom, setZoom] = useState(1);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const drag = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
    const [dragging, setDragging] = useState(false);

    useEffect(() => {
        if (!src) return;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [onClose, src]);

    if (!src) return null;

    const setZoomAt = (next: number) => {
        const value = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
        setZoom(value);
        if (value === MIN_ZOOM) setOffset({ x: 0, y: 0 });
    };

    const handleWheel = (event: ReactWheelEvent<HTMLImageElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setZoomAt(zoom + (event.deltaY < 0 ? 0.25 : -0.25));
    };

    const handlePointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
        event.stopPropagation();
        if (zoom <= MIN_ZOOM) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startX: event.clientX, startY: event.clientY, originX: offset.x, originY: offset.y };
        setDragging(true);
    };

    const handlePointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
        event.stopPropagation();
        if (!drag.current) return;
        setOffset({
            x: drag.current.originX + event.clientX - drag.current.startX,
            y: drag.current.originY + event.clientY - drag.current.startY,
        });
    };

    const handlePointerUp = (event: ReactPointerEvent<HTMLImageElement>) => {
        event.stopPropagation();
        drag.current = null;
        setDragging(false);
    };

    return (
        <div className="fixed inset-0 z-50 overflow-hidden bg-black/90" onClick={onClose}>
            <button
                type="button"
                className="fixed right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 rounded-full bg-black/60 px-4 py-2 text-lg font-semibold text-white hover:bg-black/80 hover:text-gray-200"
                onClick={(event) => {
                    event.stopPropagation();
                    onClose();
                }}
            >
                {t.detail?.close || "✕ Close"}
            </button>
            <div className="flex h-full w-full items-center justify-center overflow-hidden p-4 pt-16 pb-12" onClick={onClose}>
                <img
                    src={src}
                    alt="Full size"
                    className="max-h-[80vh] max-w-full cursor-zoom-in rounded-lg object-contain"
                    style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`, transition: dragging ? "none" : "transform 150ms ease-out" }}
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => {
                        event.stopPropagation();
                        setZoomAt(zoom === MIN_ZOOM ? 2 : MIN_ZOOM);
                    }}
                    onWheel={handleWheel}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                />
            </div>
            <p className="pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 text-center text-sm text-white/70">
                {t.detail?.clickOutside || "Click outside to close"} · {t.detail?.zoomHint || "Double-click or scroll to zoom; press Esc to close"}
            </p>
        </div>
    );
}
