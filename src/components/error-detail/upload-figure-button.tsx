"use client";

import { useRef, useState } from "react";
import { ClipboardPaste, ImagePlus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { ImageDecodeError, prepareImage, renderRegion } from "@/lib/image-pipeline";
import type { FigureSource } from "@/lib/figure-scale";

/** 从 API 错误响应中取服务端错误码，形状不符时返回空字符串 */
function apiErrorCode(error: unknown): string {
    if (typeof error !== "object" || error === null || !("data" in error)) return "";
    const data = error.data;
    if (typeof data !== "object" || data === null || !("message" in data)) return "";
    return typeof data.message === "string" ? data.message : "";
}

interface UploadFigureButtonProps {
    errorItemId: string;
    /** 上传成功后回调新的配图与显示来源 */
    onDone: (figure: { figureUploadImage: string; figureSource: FigureSource }) => void;
}

/**
 * 上传或粘贴清晰配图：从辅导 App 截图等来源补充配图，按尺寸与体积压缩后保存，
 * 保留 AI 重绘与原图来源，可随时切换。
 */
export function UploadFigureButton({ errorItemId, onDone }: UploadFigureButtonProps) {
    const { t } = useLanguage();
    const inputRef = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);

    const saveBlob = async (blob: Blob) => {
        setBusy(true);
        try {
            const prepared = await prepareImage(blob);
            try {
                const { dataUrl } = await renderRegion(prepared);
                const result = await apiClient.put<{ figureUploadImage: string; figureSource: FigureSource }>(
                    `/api/error-items/${errorItemId}/figure-image`,
                    { imageDataUrl: dataUrl },
                );
                onDone(result);
                toast.success(t.figure.uploadDone);
            } finally {
                prepared.dispose();
            }
        } catch (error) {
            if (error instanceof ImageDecodeError) {
                toast.error(t.upload.decodeErrors[error.code].replace("{format}", error.format.toUpperCase()));
            } else {
                const code = apiErrorCode(error);
                frontendLogger.error('[UploadFigure]', 'Failed to save uploaded figure', { code });
                toast.error(code === "INVALID_IMAGE" ? t.figure.uploadInvalid : t.figure.uploadFailed);
            }
        } finally {
            setBusy(false);
        }
    };

    const handleFile = (file: File | undefined) => {
        if (file) void saveBlob(file);
    };

    const handlePaste = async () => {
        if (!navigator.clipboard?.read) {
            toast.error(t.figure.pasteFailed);
            return;
        }
        setBusy(true);
        try {
            const items = await navigator.clipboard.read();
            for (const item of items) {
                const imageType = item.types.find((type) => type.startsWith("image/"));
                if (imageType) {
                    await saveBlob(await item.getType(imageType));
                    return;
                }
            }
            toast.error(t.figure.pasteNoImage);
        } catch (error) {
            frontendLogger.warn('[UploadFigure]', 'Failed to read clipboard image', { error });
            toast.error(t.figure.pasteFailed);
        } finally {
            setBusy(false);
        }
    };

    return (
        <>
            <input
                ref={inputRef}
                type="file"
                accept="image/*,.heic,.heif"
                className="hidden"
                onChange={(event) => {
                    handleFile(event.target.files?.[0]);
                    event.target.value = "";
                }}
            />
            <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={busy} className="flex items-center gap-2">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
                {busy ? t.figure.uploading : t.figure.upload}
            </Button>
            <Button variant="outline" size="sm" onClick={() => void handlePaste()} disabled={busy} className="flex items-center gap-2">
                <ClipboardPaste className="h-4 w-4" />
                {t.figure.paste}
            </Button>
        </>
    );
}
