"use client";

import { useEffect, useState } from "react";
import { drawRotatedCrop, rotatedCropGeometry, rotatedFrameSize, toSafeImageSrc } from "@/lib/image-crop";
import type { ImageRotation } from "@/lib/image-crop";
import { frontendLogger } from "@/lib/frontend-logger";

/**
 * 裁剪旋转预览：旋转角度与图片绑定（换图后回到 0 度），非 0 度时按旋转后的画面生成预览图。
 * 裁剪坐标相对旋转后的画面，最终从原图按同一角度裁剪。
 */
export function useCropRotationPreview(imageSrc: string) {
    const safeImageSrc = toSafeImageSrc(imageSrc);
    const [rotationState, setRotationState] = useState<{ src: string | undefined; rotation: ImageRotation }>({ src: imageSrc, rotation: 0 });
    const rotation = rotationState.src === imageSrc ? rotationState.rotation : 0;
    const [rotatedCache, setRotatedCache] = useState<{ src: string | undefined; rotation: ImageRotation; url: string } | null>(null);
    const rotatedSrc = rotation === 0
        ? safeImageSrc
        : (rotatedCache && rotatedCache.src === safeImageSrc && rotatedCache.rotation === rotation ? rotatedCache.url : safeImageSrc);

    useEffect(() => {
        if (!safeImageSrc || rotation === 0) return;
        let cancelled = false;
        let objectUrl: string | null = null;
        const image = new Image();
        image.decoding = "async";
        image.src = safeImageSrc;
        image.decode().then(() => {
            if (cancelled) return;
            const geometry = rotatedCropGeometry(image.naturalWidth, image.naturalHeight,
                { x: 0, y: 0, width: 1, height: 1, rotation });
            const frame = rotatedFrameSize(image.naturalWidth, image.naturalHeight, rotation);
            const canvas = document.createElement("canvas");
            canvas.width = frame.width;
            canvas.height = frame.height;
            const context = canvas.getContext("2d");
            if (!context) return;
            drawRotatedCrop(context, image, geometry, frame.width, frame.height);
            canvas.toBlob((blob) => {
                if (!blob || cancelled) return;
                objectUrl = URL.createObjectURL(blob);
                setRotatedCache({ src: safeImageSrc, rotation, url: objectUrl });
            }, "image/jpeg", 0.9);
        }).catch((error: unknown) => {
            frontendLogger.warn("[ImageCropper]", "Rotate preview failed", { error });
        });
        return () => {
            cancelled = true;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [safeImageSrc, rotation]);

    /** 相对当前角度旋转 90 度 */
    const rotate = (delta: 90 | -90) => {
        const next = ((rotation + delta) % 360 + 360) % 360;
        setRotationState({ src: imageSrc, rotation: next as ImageRotation });
    };

    return { rotation, rotatedSrc, rotate };
}
