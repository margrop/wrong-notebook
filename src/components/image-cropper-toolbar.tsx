"use client";

import { useState } from "react";
import { Eraser, SlidersHorizontal, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { BRUSH_SIZES } from "@/lib/hooks/use-crop-erase";
import type { BrushSize } from "@/lib/hooks/use-crop-erase";
import type { CropMode } from "@/lib/ui-preferences";

interface ImageCropperToolbarProps {
    mode: CropMode;
    modes: CropMode[];
    onModeChange: (mode: CropMode) => void;
    eraseEnabled: boolean;
    erasing: boolean;
    onToggleErase: () => void;
    brushSize: BrushSize;
    onBrushSizeChange: (size: BrushSize) => void;
    strokeCount: number;
    onUndoErase: () => void;
    onClearErase: () => void;
    regionCount: number;
    onClearRegions: () => void;
    partCount: number;
    onAddPart?: () => void;
    onAddFromAlbum?: () => void;
    editingPart?: boolean;
    onCancel: () => void;
    onMultiConfirm: () => void;
    onConfirm: () => void;
}

/** 裁剪弹窗底部：手机端默认折叠模式与擦除工具，单题模式常驻继续拍摄 */
export function ImageCropperToolbar({
    mode,
    modes,
    onModeChange,
    eraseEnabled,
    erasing,
    onToggleErase,
    brushSize,
    onBrushSizeChange,
    strokeCount,
    onUndoErase,
    onClearErase,
    regionCount,
    onClearRegions,
    partCount,
    onAddPart,
    onAddFromAlbum,
    editingPart,
    onCancel,
    onMultiConfirm,
    onConfirm,
}: ImageCropperToolbarProps) {
    const { t } = useLanguage();
    const [showMobileTools, setShowMobileTools] = useState(false);
    const hasExtraTools = modes.length > 1 || (eraseEnabled && mode !== "multi") || (mode === "single" && Boolean(onAddPart));
    const toolsVisibleClass = showMobileTools || erasing || mode !== "single" ? "block" : "hidden sm:block";

    const modeLabel: Record<CropMode, string> = { single: t.batchImport.singleMode, auto: t.batchImport.autoMode, multi: t.batchImport.multiMode };
    const brushLabel: Record<BrushSize, string> = { thin: t.common.cropper.brushThin, medium: t.common.cropper.brushMedium, thick: t.common.cropper.brushThick };
    const hint = mode === "multi"
        ? `${t.batchImport.hint} ${t.batchImport.regionCount.replace("{count}", String(regionCount))}`
        : erasing ? t.common.cropper.eraseHint
        : mode === "auto" ? t.batchImport.autoHint
        : partCount > 0 ? t.upload.parts.cropHint.replace("{n}", String(partCount + 1))
        : (t.common.cropper?.hint || "💡 Drag to adjust crop area");

    return (
        <div className="p-3 border-t bg-background shrink-0 space-y-2 sm:p-4 sm:space-y-3">
            <div className={`${toolsVisibleClass} space-y-2 sm:space-y-3`}>
                {modes.length > 1 && (
                    <div className={`grid gap-1 rounded-md bg-muted p-1 ${modes.length === 3 ? "grid-cols-3 sm:w-[28rem]" : "grid-cols-2 sm:w-80"}`}>
                        {modes.map((value) => (
                            <button
                                key={value}
                                type="button"
                                aria-pressed={mode === value}
                                onClick={() => onModeChange(value)}
                                className={`rounded px-2 py-1 text-xs font-medium transition-colors sm:text-sm ${mode === value ? "bg-background shadow-sm" : "text-muted-foreground"}`}
                            >
                                {modeLabel[value]}
                            </button>
                        ))}
                    </div>
                )}
                {mode === "single" && onAddFromAlbum && (
                    <Button variant="outline" size="sm" onClick={onAddFromAlbum}>{t.upload.parts.album}</Button>
                )}
                {eraseEnabled && mode !== "multi" && (
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            variant={erasing ? "secondary" : "outline"}
                            size="sm"
                            onClick={onToggleErase}
                            className="flex items-center gap-2"
                        >
                            <Eraser className="h-4 w-4" />
                            {erasing ? t.common.cropper.eraseDone : t.common.cropper.erase}
                        </Button>
                        {erasing && (
                            <>
                                <div className="flex gap-1 rounded-md bg-muted p-1">
                                    {BRUSH_SIZES.map(({ key }) => (
                                        <button
                                            key={key}
                                            type="button"
                                            aria-pressed={brushSize === key}
                                            onClick={() => onBrushSizeChange(key)}
                                            className={`rounded px-2 py-1 text-xs font-medium ${brushSize === key ? "bg-background shadow-sm" : "text-muted-foreground"}`}
                                        >
                                            {brushLabel[key]}
                                        </button>
                                    ))}
                                </div>
                                {strokeCount > 0 && (
                                    <>
                                        <Button variant="ghost" size="sm" onClick={onUndoErase} className="flex items-center gap-1.5">
                                            <Undo2 className="h-4 w-4" />
                                            {t.common.cropper.undoErase}
                                        </Button>
                                        <Button variant="ghost" size="sm" onClick={onClearErase} className="flex items-center gap-1.5">
                                            <Trash2 className="h-4 w-4" />
                                            {t.common.cropper.clearErase}
                                        </Button>
                                    </>
                                )}
                            </>
                        )}
                    </div>
                )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                <p className="hidden text-sm text-muted-foreground sm:block">{hint}</p>
                <div className="flex flex-wrap items-center gap-2 justify-end">
                    {hasExtraTools && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="mr-auto h-8 px-2 text-xs text-muted-foreground sm:hidden"
                            onClick={() => setShowMobileTools((v) => !v)}
                            data-testid="cropper-mobile-tools-toggle"
                        >
                            <SlidersHorizontal className="mr-1 h-3.5 w-3.5" />
                            {showMobileTools ? t.common.cropper.hideTools : t.common.cropper.moreTools}
                        </Button>
                    )}
                    {mode === "multi" && regionCount > 0 && (
                        <Button variant="ghost" onClick={onClearRegions}>
                            {t.batchImport.clear}
                        </Button>
                    )}
                    <Button variant="outline" className="h-8 sm:h-9" onClick={onCancel}>
                        {t.common.cancel || "Cancel"}
                    </Button>
                    {mode === "multi" ? (
                        <Button className="h-8 sm:h-9" onClick={onMultiConfirm} disabled={regionCount === 0}>
                            {t.batchImport.start.replace("{count}", String(regionCount))}
                        </Button>
                    ) : (
                        <div className={mode === "single" && onAddPart ? "grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto" : "contents"}>
                            {mode === "single" && onAddPart && (
                                <Button
                                    variant="secondary"
                                    className="h-9 px-3"
                                    onClick={onAddPart}
                                    data-testid="crop-add-part"
                                >
                                    {t.upload.parts.addNext}
                                </Button>
                            )}
                            <Button className="h-9 px-2 max-sm:text-xs" onClick={onConfirm}>
                                {mode === "auto" ? t.batchImport.autoStart
                                    : editingPart ? t.upload.parts.save
                                    : partCount > 0 ? t.upload.parts.confirm.replace("{count}", String(partCount + 1))
                                    : onAddPart ? t.upload.parts.recognize
                                    : (t.common.confirm || "Confirm")}
                            </Button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
