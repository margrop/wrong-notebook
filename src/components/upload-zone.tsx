"use client";

import { Camera, FileUp, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { useUploadZone, isScreenshotSupported } from "@/lib/hooks/use-upload-files";
import { DragDropArea } from "./upload-zone/drag-drop-area";
import { HiddenFileInputs, ImageSourceButtons } from "./upload-zone/image-source-buttons";
import { PasteButton, ScreenshotButton } from "./upload-zone/paste-screenshot-buttons";

interface UploadZoneProps {
    onImageSelect: (file: File) => void;  // 改为传递 File 对象
    isAnalyzing: boolean;
    /** 一次选择多张图片时交给父组件排队；不传则逐张按第一张处理 */
    onImagesSelect?: (files: File[]) => void;
    /** 错题来源（选填） */
    source?: string;
    onSourceChange?: (source: string) => void;
    /** 手机端极简拍照模式：仅保留主拍照按钮与轻量相册/文件导入入口，隐藏拖拽区与桌面工具 */
    mobileCaptureOnly?: boolean;
    /** 手机端点击弱化的「导入文件」入口时切换到题库文件导入面板 */
    onOpenFileImport?: () => void;
    /** 是否开启「导入前人工确认」，用于调整手机端拍照提示文案 */
    confirmBeforeImport?: boolean;
}

export function UploadZone({
    onImageSelect,
    onImagesSelect,
    isAnalyzing,
    source = "",
    onSourceChange,
    mobileCaptureOnly = false,
    onOpenFileImport,
    confirmBeforeImport = false,
}: UploadZoneProps) {
    const { t } = useLanguage();
    const zone = useUploadZone({ onImageSelect, onImagesSelect, isAnalyzing });

    if (mobileCaptureOnly) {
        return (
            <div className="flex flex-col items-center gap-4 py-4" data-testid="mobile-capture-zone">
                <HiddenFileInputs
                    cameraInput={zone.cameraInput}
                    albumInput={zone.albumInput}
                    fileInput={zone.fileInput}
                    handlePicked={zone.handlePicked}
                    allowMultiple={Boolean(onImagesSelect)}
                />
                <Button
                    type="button"
                    size="lg"
                    disabled={zone.isAnalyzing}
                    onClick={() => zone.openSource("camera")}
                    className="flex h-36 w-full max-w-sm flex-col items-center justify-center gap-2 rounded-2xl shadow-md"
                    data-testid="mobile-camera-cta"
                >
                    <Camera className="h-10 w-10" />
                    <span className="text-lg font-semibold">{t.upload.mobileCameraCta}</span>
                    <span className="text-xs font-normal opacity-90">{confirmBeforeImport ? t.upload.mobileCameraHintReview : t.upload.mobileCameraHint}</span>
                </Button>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={zone.isAnalyzing}
                        onClick={() => zone.openSource("album")}
                        className="rounded-full px-5"
                        data-testid="mobile-album-cta"
                    >
                        <Images className="mr-1.5 h-4 w-4" />
                        {t.upload.album}
                    </Button>
                    {onOpenFileImport && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={zone.isAnalyzing}
                            onClick={onOpenFileImport}
                            className="rounded-full px-4 text-muted-foreground hover:text-foreground"
                            data-testid="mobile-file-import-cta"
                        >
                            <FileUp className="mr-1.5 h-4 w-4" />
                            {t.upload.mobileFileImport}
                        </Button>
                    )}
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {onSourceChange && (
                <div className="space-y-2">
                    <Label htmlFor="photo-source">{t.upload.sourceLabel || "Question source"}</Label>
                    <Input
                        id="photo-source"
                        value={source}
                        onChange={(event) => onSourceChange(event.target.value)}
                        placeholder={t.upload.sourcePlaceholder || "e.g. Midterm exam (optional)"}
                        maxLength={200}
                        disabled={isAnalyzing}
                    />
                </div>
            )}
            {/* 隐藏的选择器始终存在，桌面端「从文件选择」也可用 */}
            <HiddenFileInputs
                cameraInput={zone.cameraInput}
                albumInput={zone.albumInput}
                fileInput={zone.fileInput}
                handlePicked={zone.handlePicked}
                allowMultiple={Boolean(onImagesSelect)}
            />
            {/* 触屏设备（手机、平板）显示拍照、相册、文件三个独立入口；用 CSS 媒体查询判断，不依赖渲染时的状态 */}
            {zone.isClient && (
                <ImageSourceButtons
                    openSource={zone.openSource}
                    isAnalyzing={zone.isAnalyzing}
                />
            )}
            <DragDropArea
                getRootProps={zone.getRootProps}
                getInputProps={zone.getInputProps}
                isDragActive={zone.isDragActive}
                isAnalyzing={zone.isAnalyzing}
            />
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-start justify-center gap-4">
                {/* 剪贴板粘贴按钮 - 只在客户端渲染 */}
                {zone.isClient && (
                    <PasteButton
                        onPaste={() => { void zone.handleClipboardRead(); }}
                        isAnalyzing={zone.isAnalyzing}
                    />
                )}
                {/* 屏幕截图按钮 - 只在客户端渲染 */}
                {zone.isClient && isScreenshotSupported(zone.isClient) && (
                    <ScreenshotButton
                        onScreenshot={() => { void zone.handleScreenshot(); }}
                        isAnalyzing={zone.isAnalyzing}
                        isScreenshotting={zone.isScreenshotting}
                    />
                )}
            </div>
        </div>
    );
}
