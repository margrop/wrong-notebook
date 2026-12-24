"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { RotateCcw, RotateCw } from "lucide-react";
import ReactCrop from "react-image-crop";
import type { Crop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ImageCropperToolbar } from "@/components/image-cropper-toolbar";
import { QuestionPartThumbnails } from "@/components/question-part-thumbnails";
import type { PartControls } from "@/components/question-part-thumbnails";
import { RegionSelector } from "@/components/region-selector";
import { ZoomControls } from "@/components/zoom-controls";
import { useLanguage } from "@/contexts/LanguageContext";
import { cropImageRegions } from "@/lib/image-crop";
import type { ImageRegion } from "@/lib/image-crop";
import { frontendLogger } from "@/lib/frontend-logger";
import { useCropErase } from "@/lib/hooks/use-crop-erase";
import { useCropRotationPreview } from "@/lib/hooks/use-crop-rotation-preview";
import { useImageZoom } from "@/lib/hooks/use-image-zoom";
import { useStoredChoice } from "@/lib/hooks/use-stored-choice";
import { CROP_MODE_STORAGE_KEY, CROP_MODES } from "@/lib/ui-preferences";
import type { CropMode } from "@/lib/ui-preferences";

// 未缩放时图片适应弹窗的尺寸
const FIT_STYLE: Record<CropMode, CSSProperties> = {
    single: { maxHeight: "70vh", maxWidth: "100%", objectFit: "contain" },
    auto: { maxHeight: "65vh", maxWidth: "100%", objectFit: "contain" },
    multi: { maxHeight: "65vh", maxWidth: "100%", objectFit: "contain" },
};
// 裁剪手柄最多向图片下边外伸出 12px，为它预留 16px
const BOTTOM_HANDLE_SPACE = 16;

interface ImageCropperProps {
    imageSrc: string;
    open: boolean;
    onClose: () => void;
    /** 返回按显示图片裁剪出的图片（预览图即原图时使用） */
    onCropComplete?: (croppedImageBlob: Blob) => void;
    /** 提供时显示「多题框选」模式，返回每个框裁剪出的图片 */
    onMultiCropComplete?: (croppedImageBlobs: Blob[]) => void;
    /** 提供时只返回相对坐标（0～1），由调用方从原图裁剪；multi 为 true 表示多题框选，此时也会显示「多题框选」模式 */
    onRegionsSelected?: (regions: ImageRegion[], multi: boolean) => void;
    /** 与 onRegionsSelected 一起使用时是否提供多题框选，默认提供 */
    allowMulti?: boolean;
    /** 提供时显示「自动分题」模式：返回所框的试卷区域（相对坐标），由 AI 识别其中的每道题 */
    onAutoSplit?: (region: ImageRegion) => void;
    /** 单题模式下提供「继续拍摄」：返回这一段的区域，由调用方暂存后继续选下一张 */
    onAddPart?: (region: ImageRegion) => void;
    /** 已暂存的段数：大于 0 时本张是后续段，确认后与前面各段拼成一题 */
    partCount?: number;
    onContinueFile?: (file: File) => void;
    partControls?: PartControls;
    editingPart?: boolean;
    /** 提供「擦除做题痕迹」画笔，裁剪结果一并擦除；默认提供 */
    eraseEnabled?: boolean;
}

export function ImageCropper({ imageSrc, open, onClose, onCropComplete, onMultiCropComplete, onRegionsSelected, allowMulti = true, onAutoSplit, onAddPart, partCount = 0, onContinueFile, partControls, editingPart, eraseEnabled = true }: ImageCropperProps) {
    const { t } = useLanguage();
    const { rotation, rotatedSrc, rotate: rotatePreview } = useCropRotationPreview(imageSrc);
    // 始终保存百分比坐标，缩放改变图片显示尺寸后仍然准确
    const [crop, setCrop] = useState<Crop>();
    const camera = useRef<HTMLInputElement>(null);
    const album = useRef<HTMLInputElement>(null);
    const pickNext = (input: HTMLInputElement | null) => {
        // 在点击事件内唤起相机，异步裁剪完成后浏览器可能已撤销用户激活。
        input?.click();
        onAddPart?.(selectedRegion());
    };
    const acceptFile = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) onContinueFile?.(file);
    };
    const imgRef = useRef<HTMLImageElement>(null);
    // 记住上次选的模式；本裁剪框不提供该模式（如已有暂存分段时没有自动分题）时用单题裁剪
    const [savedMode, saveMode] = useStoredChoice<CropMode>(CROP_MODE_STORAGE_KEY, CROP_MODES, "single");
    const multiEnabled = !!onMultiCropComplete || (!!onRegionsSelected && allowMulti);
    const modes: CropMode[] = ["single", ...(onAutoSplit ? ["auto" as const] : []), ...(multiEnabled ? ["multi" as const] : [])];
    const mode: CropMode = modes.includes(savedMode) ? savedMode : "single";
    // 高度按实际图片区测量，不按视口高度估算
    const [fitHeight, setFitHeight] = useState<number | null>(null);
    const fitStyle = fitHeight === null ? FIT_STYLE[mode] : { ...FIT_STYLE[mode], maxHeight: `${Math.max(0, fitHeight - BOTTOM_HANDLE_SPACE)}px` };
    const { containerRef, container, zoom, imageStyle, measureImage, zoomIn, zoomOut, reset: resetZoom } = useImageZoom(fitStyle);
    // 换图后回到 100%
    useEffect(() => {
        resetZoom();
    }, [imageSrc, resetZoom]);
    // 图片区随弹窗、底部工具栏与窗口尺寸变化，按实际内容高度收紧图片，保证选框下边线可见
    useEffect(() => {
        if (!container) return;
        const observer = new ResizeObserver(([entry]) => setFitHeight(entry.contentRect.height));
        observer.observe(container);
        return () => observer.disconnect();
    }, [container]);
    // 适应高度改变后图片宽度也改变，重新记录 100% 时的缩放基准
    useEffect(() => {
        const image = container?.querySelector("img");
        measureImage(image instanceof HTMLImageElement ? image : null);
    }, [container, fitStyle.maxHeight, zoom, measureImage]);
    // 框选结果与图片绑定，换图后自动清空
    const [regionState, setRegionState] = useState<{ src: string; regions: ImageRegion[] }>({ src: imageSrc, regions: [] });
    const regions = regionState.src === imageSrc ? regionState.regions : [];
    const setRegions = (next: ImageRegion[]) => setRegionState({ src: imageSrc, regions: next });
    const multiImgRef = useRef<HTMLImageElement>(null);
    const [imageReady, setImageReady] = useState(0);
    const {
        strokes, setStrokes, erasing, setErasing, toggleErasing,
        brushSize, setBrushSize, eraseCanvasRef, handleEraseDown, handleEraseMove, handleEraseUp,
    } = useCropErase({
        imageSrc, eraseEnabled, mode, imageReady, zoom,
        fitMaxHeight: fitStyle.maxHeight,
        imageRef: imgRef,
    });
    const setMode = (next: CropMode) => {
        resetZoom();
        saveMode(next);
        if (next === "multi") {
            setErasing(false);
            setStrokes([]);
        }
    };
    const rotate = (delta: 90 | -90) => {
        rotatePreview(delta);
        setCrop(undefined);
        setRegions([]);
        setStrokes([]);
        resetZoom();
    };
    const handleMultiConfirm = async () => {
        if (regions.length === 0) return;
        if (onRegionsSelected) {
            onRegionsSelected(regions.map((region) => ({ ...region, rotation })), true);
            setRegions([]);
            return;
        }
        if (!multiImgRef.current || !onMultiCropComplete) return;
        try {
            onMultiCropComplete(await cropImageRegions(multiImgRef.current, regions.map((region) => ({ ...region, rotation: 0 }))));
            setRegions([]);
        } catch (e) {
            frontendLogger.error('[ImageCropper]', 'Multi-image crop failed', { error: e });
        }
    };
    function onImageLoad(e: React.SyntheticEvent<HTMLImageElement>) {
        // 默认框选整张图片，不拖动直接确认即为整图
        setCrop({ unit: '%', x: 0, y: 0, width: 100, height: 100 });
        measureImage(e.currentTarget);
        setImageReady((value) => value + 1);
    }
    // 没有有效选框（如只点了一下）时使用整张图片
    const selectedRegion = (): ImageRegion => {
        const base = crop && crop.width > 0 && crop.height > 0
            ? { x: crop.x / 100, y: crop.y / 100, width: crop.width / 100, height: crop.height / 100 }
            : { x: 0, y: 0, width: 1, height: 1 };
        return { ...base, rotation, ...(strokes.length ? { erase: strokes } : {}) };
    };
    const handleConfirm = async () => {
        const region = selectedRegion();
        if (mode === "auto" && onAutoSplit) {
            onAutoSplit(region);
            return;
        }
        if (onRegionsSelected) {
            onRegionsSelected([region], false);
            return;
        }
        if (!imgRef.current || !onCropComplete) return;
        try {
            const [croppedBlob] = await cropImageRegions(imgRef.current, [{ ...region, rotation: 0 }]);
            onCropComplete(croppedBlob);
        } catch (e) {
            frontendLogger.error('[ImageCropper]', 'Crop failed', { error: e });
        }
    };

    return (
        <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            {onContinueFile && (
                <>
                    <input hidden ref={camera} type="file" accept="image/*" capture="environment" onChange={acceptFile} data-testid="continue-camera" />
                    <input hidden ref={album} type="file" accept="image/*" onChange={acceptFile} data-testid="continue-album" />
                </>
            )}
            <DialogContent className="max-w-3xl lg:max-w-5xl h-[90vh] flex flex-col p-0 gap-0">
                <DialogHeader className="p-4 border-b shrink-0">
                    <DialogTitle>{t.common.cropper?.title || "Crop Image"}</DialogTitle>
                </DialogHeader>

                <div className="relative min-h-0 flex-1 bg-black">
                    {/* m-auto 居中：图片放大超出容器后仍能滚动到左上角 */}
                    <div ref={containerRef} className="flex h-full w-full overflow-auto p-2 sm:p-4">
                        <div className="m-auto">
                            {mode === "multi" ? (
                                <RegionSelector ref={multiImgRef} imageSrc={rotatedSrc} regions={regions} onChange={setRegions}
                                    imageStyle={imageStyle} onImageLoad={(e) => measureImage(e.currentTarget)} />
                            ) : (
                                <div className="relative inline-block select-none">
                                    <ReactCrop crop={crop} onChange={(_, percentCrop) => setCrop(percentCrop)} disabled={erasing}>
                                        <img ref={imgRef} alt="Crop me" src={rotatedSrc} onLoad={onImageLoad} style={imageStyle} className="block" />
                                    </ReactCrop>
                                    {eraseEnabled && (
                                        <canvas ref={eraseCanvasRef} aria-hidden className={`absolute inset-0 ${erasing ? "cursor-crosshair" : "pointer-events-none"}`}
                                            style={{ touchAction: "none" }} onPointerDown={handleEraseDown} onPointerMove={handleEraseMove}
                                            onPointerUp={handleEraseUp} onPointerCancel={handleEraseUp} />
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                    <div className="absolute left-3 top-3 flex gap-1 rounded-md bg-background/90 p-1 shadow-sm">
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => rotate(-90)} aria-label={t.common.cropper.rotateLeft} title={t.common.cropper.rotateLeft}><RotateCcw className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => rotate(90)} aria-label={t.common.cropper.rotateRight} title={t.common.cropper.rotateRight}><RotateCw className="h-4 w-4" /></Button>
                    </div>
                    <div className="absolute right-3 top-3"><ZoomControls zoom={zoom} onZoomIn={zoomIn} onZoomOut={zoomOut} onReset={resetZoom} /></div>
                </div>

                {partControls && partCount > 0 && (
                    <div className="shrink-0 px-3 py-1"><QuestionPartThumbnails {...partControls} current={rotatedSrc} /></div>
                )}
                <ImageCropperToolbar
                    mode={mode} modes={modes} onModeChange={setMode} eraseEnabled={eraseEnabled} erasing={erasing} onToggleErase={toggleErasing}
                    brushSize={brushSize} onBrushSizeChange={setBrushSize} strokeCount={strokes.length} onUndoErase={() => setStrokes(strokes.slice(0, -1))}
                    onClearErase={() => setStrokes([])} regionCount={regions.length} onClearRegions={() => setRegions([])} partCount={partCount}
                    onAddPart={onAddPart ? () => pickNext(camera.current) : undefined}
                    onAddFromAlbum={onAddPart && onContinueFile ? () => pickNext(album.current) : undefined}
                    editingPart={editingPart} onCancel={onClose} onMultiConfirm={handleMultiConfirm} onConfirm={handleConfirm}
                />
            </DialogContent>
        </Dialog>
    );
}
