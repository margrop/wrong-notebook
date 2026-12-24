"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getAnalysisErrorMessage } from "@/lib/question/analysis-error";
import { getErrorMessage } from "@/lib/error-message";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { createImportBatch } from "@/lib/import/import-batch-client";
import { createImportTask } from "@/lib/import/import-task-client";
import { ImageDecodeError, prepareImage } from "@/lib/image-pipeline";
import type { PreparedImage } from "@/lib/image-pipeline";
import type { ImageRegion } from "@/lib/image-crop";
import { stackQuestionImages } from "@/lib/import/batch-crop";
import {
    buildCreateTaskParams,
    buildImageBatchParams,
    buildStageList,
    MAX_QUESTION_PARTS,
    renderRegions,
    toStackedBatchImage,
} from "@/lib/import/question-import-flow";
import type { BatchImage } from "@/lib/import/question-import-flow";
import type { ProgressStatus } from "@/components/ui/progress-feedback";
import type { ImportTaskDetail } from "@/lib/import/import-task-types";
import type { Translations } from "@/lib/translations";

type Photo = { prepared: PreparedImage; original: File };
type QuestionPart = BatchImage & { original: File };

export interface ImageFlowDeps {
    logPrefix: string;
    t: Translations;
    language: "zh" | "en";
    analyzeSubjectId?: string | null;
    fixedSubjectId?: string;
    confirmBeforeImport: boolean;
    /** 强制直接入库（移动端默认）：即使账号开启了人工确认也直接入库 */
    forceAutoImport?: boolean;
    /** 静默入库模式（移动端默认）：提交后仅轻提示，不打断继续拍照 */
    silentOnSuccess?: boolean;
    importSubjectId?: string | null;
    source?: string | null;
    setAnalysisStep: (step: ProgressStatus) => void;
    setTask: (task: ImportTaskDetail) => void;
    setPendingTaskId: (id: string) => void;
    clearLastImported: () => void;
    clearSaveError: () => void;
}

/**
 * 图片导入流程：选择照片 → 裁剪 → 上传创建识别任务 / 批量导入 / 自动分题。
 * 管理裁剪器状态、分段暂存、批量图片与已完成阶段列表。
 */
export function useImageImportFlow(deps: ImageFlowDeps) {
    const { logPrefix, t, language, analyzeSubjectId, fixedSubjectId, confirmBeforeImport, forceAutoImport = false, silentOnSuccess = false, importSubjectId, source } = deps;
    const router = useRouter();
    const [croppingImage, setCroppingImage] = useState<string | null>(null);
    const [isCropperOpen, setIsCropperOpen] = useState(false);
    const [batchImages, setBatchImages] = useState<BatchImage[] | null>(null);
    const [parts, setParts] = useState<QuestionPart[]>([]);
    const [editingPart, setEditingPart] = useState<QuestionPart | null>(null);
    const savingPart = useRef<Promise<boolean> | null>(null);
    const [completedStages, setCompletedStages] = useState<ReturnType<typeof buildStageList>>([]);
    const preparedRef = useRef<Photo | null>(null);

    const pendingImagesRef = useRef<File[]>([]);
    // 离开页面时释放解码后的原图与预览图；只在卸载时执行，重新渲染不能释放（裁剪还要用原图）
    useEffect(() => () => preparedRef.current?.prepared.dispose(), []);

    const targetCtx = { fixedSubjectId, confirmBeforeImport, forceAutoImport, importSubjectId, source };

    const decodeErrorMessage = (error: ImageDecodeError) =>
        t.upload.decodeErrors[error.code].replace("{format}", error.format.toUpperCase());

    /** 选择照片：读取并解码（HEIC/HEIF 在此转换为 JPEG 并校正方向），生成缩略图后打开裁剪 */
    const selectImage = async (file: File) => {
        deps.clearLastImported();
        deps.clearSaveError();
        setCompletedStages([]);
        deps.setAnalysisStep('reading');
        try {
            const prepared = await prepareImage(file, () => deps.setAnalysisStep('converting'));
            preparedRef.current?.prepared.dispose();
            preparedRef.current = { prepared, original: file };
            frontendLogger.info(logPrefix, 'Image decoded', {
                format: prepared.format, sourceType: prepared.sourceType, sourceBytes: prepared.sourceBytes,
                width: prepared.width, height: prepared.height, decoder: prepared.decoder, ...prepared.timings,
            });
            setCroppingImage(prepared.previewUrl);
            setIsCropperOpen(true);
        } catch (error) {
            const message = error instanceof ImageDecodeError ? decodeErrorMessage(error) : getErrorMessage(error);
            frontendLogger.warn(logPrefix, 'Image decode failed', {
                code: error instanceof ImageDecodeError ? error.code : 'UNKNOWN',
                format: error instanceof ImageDecodeError ? error.format : 'unknown',
                sourceType: file.type, sourceBytes: file.size,
            });
            toast.error(message);
            void drainPendingImages();
        } finally {
            deps.setAnalysisStep('idle');
        }
    };

    /** 一次选择多张图片时排队：第一张照常裁剪，上传完成后继续下一张 */
    const drainPendingImages = async () => {
        const next = pendingImagesRef.current.shift();
        if (next) await selectImage(next);
    };
    const selectImages = async (files: File[]) => {
        if (files.length === 0) return;
        pendingImagesRef.current = files.slice(1);
        if (files.length > 1) {
            toast.info(t.upload.multiImageQueued.replace("{count}", String(files.length)));
        }
        await selectImage(files[0]);
    };
    const uploadImage = async (image: BatchImage) => {
        const startTime = Date.now();
        setCompletedStages(buildStageList(image.timings, t));
        try {
            deps.setAnalysisStep('uploading');
            const task = await createImportTask(buildCreateTaskParams(image, { ...targetCtx, language, analyzeSubjectId }));
            const uploadMs = Date.now() - startTime;
            frontendLogger.info(logPrefix, 'Import task created', { taskId: task.id, ...image.info, ...image.timings, uploadMs });
            deps.setPendingTaskId(task.id);
            deps.setTask(task);
            if (silentOnSuccess) {
                toast.info(task.mode === "review" ? t.upload.mobileReviewSubmitted : t.upload.mobileSilentSubmitted);
            }
        } catch (error) {
            frontendLogger.error(logPrefix, 'Upload failed', { errorDuration: Date.now() - startTime, error: getErrorMessage(error) });
            toast.error(getAnalysisErrorMessage(error, t));
        } finally {
            deps.setAnalysisStep('idle');
            setCompletedStages([]);
            void drainPendingImages();
        }
    };

    /** 把各段纵向拼成一张图后上传；失败时保留已暂存的段，可重试 */
    const uploadParts = async (list: BatchImage[]) => {
        deps.setAnalysisStep('compressing');
        let image: BatchImage;
        try {
            const rendered = await stackQuestionImages(list.map((part) => part.dataUrl));
            image = toStackedBatchImage(list, rendered);
        } catch (error) {
            frontendLogger.error(logPrefix, 'Stack parts failed', { parts: list.length, error: getErrorMessage(error) });
            toast.error(getAnalysisErrorMessage(error, t));
            deps.setAnalysisStep('idle');
            return;
        }
        frontendLogger.info(logPrefix, 'Question parts stacked', { parts: list.length, width: image.info.outputWidth, height: image.info.outputHeight });
        setParts([]);
        await uploadImage(image);
    };

    const savePart = async ({ prepared, original }: Photo, region: ImageRegion) => {
        setIsCropperOpen(false);
        deps.setAnalysisStep('compressing');
        try {
            const [image] = await renderRegions(prepared, [region]);
            setParts((current) => [...current, { ...image, original }]);
            return true;
        } catch (error) {
            frontendLogger.error(logPrefix, 'Crop part failed', { error: getErrorMessage(error) });
            toast.error(getAnalysisErrorMessage(error, t));
            setIsCropperOpen(true);
            return false;
        } finally {
            deps.setAnalysisStep('idle');
        }
    };

    // 选择器必须在点击时打开，快速返回的照片要等前一张裁剪完成才能替换原图。
    const addPart = (region: ImageRegion) => {
        const photo = preparedRef.current;
        if (!photo || parts.length >= MAX_QUESTION_PARTS - 1) return;
        savingPart.current = savePart(photo, region);
        return savingPart.current;
    };
    const continueFile = async (file: File) => {
        if (await savingPart.current) await selectImage(file);
    };
    const partControls = {
        parts: parts.map((part) => part.dataUrl),
        onEdit: (index: number) => setEditingPart(parts[index]),
        onRemove: (index: number) => setParts((current) => current.filter((_, i) => i !== index)),
    };
    const partEditor = editingPart && {
        file: editingPart.original,
        onClose: () => setEditingPart(null),
        onSave: (image: BatchImage) => {
            setParts((current) => current.map((part) =>
                part === editingPart ? { ...image, original: part.original } : part));
            setEditingPart(null);
        },
    };

    /** 裁剪完成：单题直接上传（有暂存的段时与其拼成一题），多题进入批量导入 */
    const cropRegions = async (regions: ImageRegion[], multi: boolean) => {
        const prepared = preparedRef.current?.prepared;
        if (!prepared || regions.length === 0) return;
        setIsCropperOpen(false);
        setCompletedStages(buildStageList(prepared.timings, t));
        deps.setAnalysisStep('compressing');
        let images: BatchImage[];
        try {
            images = await renderRegions(prepared, regions);
        } catch (error) {
            frontendLogger.error(logPrefix, 'Crop failed', { error: getErrorMessage(error) });
            toast.error(getAnalysisErrorMessage(error, t));
            deps.setAnalysisStep('idle');
            return;
        }
        if (multi) {
            deps.setAnalysisStep('idle');
            setCompletedStages([]);
            deps.clearLastImported();
            deps.clearSaveError();
            setBatchImages(images);
            return;
        }
        if (parts.length > 0) {
            await uploadParts([...parts, images[0]]);
            return;
        }
        await uploadImage(images[0]);
    };

    /** 照片自动分题：按所选区域从原图裁剪压缩，上传整页图并在后台由模型分题，进入批次页等待结果 */
    const autoSplitImage = async (region: ImageRegion) => {
        const prepared = preparedRef.current?.prepared;
        if (!prepared) return;
        setIsCropperOpen(false);
        setCompletedStages(buildStageList(prepared.timings, t));
        deps.setAnalysisStep('compressing');
        try {
            const [image] = await renderRegions(prepared, [region]);
            setCompletedStages(buildStageList(image.timings, t));
            deps.setAnalysisStep('uploading');
            const batch = await createImportBatch(buildImageBatchParams(image, { ...targetCtx, language, analyzeSubjectId }));
            frontendLogger.info(logPrefix, 'Image batch created', { batchId: batch.id, ...image.info });
            if (pendingImagesRef.current.length > 0) {
                const remaining = pendingImagesRef.current.length;
                pendingImagesRef.current = [];
                toast.warning(t.upload.autoSplitSkippedRemaining.replace("{remaining}", String(remaining)));
            }
            router.push(`/import-batches/${batch.id}`);
        } catch (error) {
            frontendLogger.error(logPrefix, 'Image batch failed', { error: getErrorMessage(error) });
            toast.error(getAnalysisErrorMessage(error, t));
        } finally {
            deps.setAnalysisStep('idle');
            setCompletedStages([]);
        }
    };

    return {
        croppingImage, isCropperOpen, setIsCropperOpen,
        batchImages, setBatchImages,
        parts, partControls, partEditor, continueFile,
        completedStages,
        preparedRef,
        selectImage, selectImages, cropRegions, addPart,
        uploadImage, uploadParts, autoSplitImage,
        finishParts: () => uploadParts(parts),
        discardParts: () => setParts([]),
        closeBatch: () => setBatchImages(null),
        closeCropper: () => {
            pendingImagesRef.current = [];
            setIsCropperOpen(false);
        },
    };
}
