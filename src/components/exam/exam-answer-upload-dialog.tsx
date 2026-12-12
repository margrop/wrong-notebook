"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ManualAnswerCrop } from "@/components/exam/answer-upload/manual-answer-crop";
import {
    cropAnswerDataUrl,
    cropRegionFromDataUrl,
    photoDataUrl,
    preparePhoto,
    renderPdfPageBlobs,
    scanExamQrAnchors,
} from "@/components/exam/answer-upload/image-processing";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { confirmDialog } from "@/lib/feedback";
import { planPageAnswerCrops } from "@/lib/exam/exam-answer-crop";
import type { AnchorMarkerSource, CropQuestionSource, NormalizedQrAnchor } from "@/lib/exam/exam-answer-crop";
import { pairedCrops } from "@/lib/exam/paired-qr";
import { parsePrintRegions } from "@/lib/exam/exam-regions";
import type { ImageRegion } from "@/lib/image-crop";
import type { ExamAnswerSheet, ExamPaperDetail } from "@/types/api";

interface ExamAnswerUploadDialogProps {
    paper: ExamPaperDetail;
    open: boolean;
    onClose: () => void;
    /** 上传、修正或删除后通知父级重新加载试卷详情（刷新题目上的作答图像） */
    onChanged: () => void | Promise<void>;
    grading?: boolean;
}

/** 照片页的定位二维码对应的打印页号；无标记或跨页时返回 null 并说明冲突 */
function inferPage(anchors: NormalizedQrAnchor[], questions: ExamPaperDetail["questions"]): { page: number | null; conflict: boolean } {
    const pages = new Set<number>();
    for (const anchor of anchors) {
        const question = questions.find((candidate) => candidate.id === anchor.questionId);
        for (const marker of parsePrintRegions(question?.qrMarkers) ?? []) pages.add(marker.page);
    }
    if (pages.size === 0) return { page: null, conflict: false };
    if (pages.size > 1) return { page: null, conflict: true };
    return { page: [...pages][0], conflict: false };
}

/** 按题目汇总已保存的打印区域与二维码位置，供本页配准使用 */
function buildPlanSources(questions: ExamPaperDetail["questions"]): { crops: CropQuestionSource[]; markers: AnchorMarkerSource[] } {
    const crops: CropQuestionSource[] = [];
    const markers: AnchorMarkerSource[] = [];
    for (const question of questions) {
        const fragments = parsePrintRegions(question.printRegions);
        if (fragments) crops.push({ questionId: question.id, fragments });
        for (const marker of parsePrintRegions(question.qrMarkers) ?? []) markers.push({ questionId: question.id, marker });
    }
    return { crops, markers };
}

/** 未使用的页号，从 1 开始；用于没有识别到二维码的照片 */
function nextUnusedPage(sheets: ExamAnswerSheet[]): number {
    const used = new Set(sheets.map((sheet) => sheet.page));
    let page = 1;
    while (used.has(page)) page += 1;
    return page;
}

/** 试卷拍照批改的上传与人工修正入口：上传整页照片、按二维码切出作答区域、修正缺失题目 */
export function ExamAnswerUploadDialog({ paper, open, onClose, onChanged, grading }: ExamAnswerUploadDialogProps) {
    const { t } = useLanguage();
    const messages = t.exam.answerUpload;
    const [sheets, setSheets] = useState<ExamAnswerSheet[]>(paper.answerSheets ?? []);
    const [busy, setBusy] = useState(false);
    const [pendingCount, setPendingCount] = useState(0);
    const [message, setMessage] = useState<string | null>(null);
    const [manual, setManual] = useState<{ questionId: string; sheetId: string } | null>(null);
    const [manualSaving, setManualSaving] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);
    const cameraInputRef = useRef<HTMLInputElement>(null);

    // 父级刷新试卷详情后同步照片页列表
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 同步父级重新加载的作答照片列表
        setSheets(paper.answerSheets ?? []);
    }, [paper.answerSheets]);

    const readyQuestions = paper.questions.filter((question) => question.status === "ready" && question.questionText);
    const croppedQuestions = readyQuestions.filter((question) => (question.answerCrops?.length ?? 0) > 0);
    const missingQuestions = readyQuestions.filter((question) => (question.answerCrops?.length ?? 0) === 0);
    const manualSheet = manual ? sheets.find((sheet) => sheet.id === manual.sheetId) ?? null : null;
    const manualQuestion = manual ? paper.questions.find((question) => question.id === manual.questionId) ?? null : null;

    const mergeSheet = (sheet: ExamAnswerSheet) => {
        setSheets((previous) => [...previous.filter((candidate) => candidate.page !== sheet.page), sheet].sort((a, b) => a.page - b.page));
    };

    /** 处理一张照片或 PDF 的一页：扫码、定位页号、按配准切图并保存整页与切图 */
    const uploadPhoto = async (file: Blob, currentSheets: ExamAnswerSheet[]): Promise<ExamAnswerSheet | null> => {
        const prepared = await preparePhoto(file);
        const ids = new Set(readyQuestions.map(question => question.id));
        const scanned = scanExamQrAnchors(prepared.imageData, paper.id).filter(anchor => ids.has(anchor.questionId));
        // 收尾码只参与本地配对，已保存的锚点仍使用原版右上码格式。
        const anchors = scanned.filter(anchor => !anchor.end);
        const paired = pairedCrops(scanned, prepared.width, prepared.height);
        const { page, conflict } = inferPage(anchors, paper.questions);
        if (conflict && !paired.length) {
            setMessage(messages.pageConflict);
            return null;
        }
        // 实际分页可能与预览不一致，不能因页号相同而覆盖另一组题目的照片。
        const occupied = currentSheets.find(sheet => sheet.page === page);
        const sameQuestions = (sheet: ExamAnswerSheet) => sheet.crops.length === paired.length
            && sheet.crops.every(crop => paired.some(item => item.questionId === crop.questionId));
        const previous = paired.length ? currentSheets.find(sameQuestions) : undefined;
        const targetPage = previous?.page ?? (scanned.some(anchor => anchor.end) && occupied
            ? nextUnusedPage(currentSheets) : page ?? nextUnusedPage(currentSheets));
        const sources = buildPlanSources(paper.questions);
        // 发现收尾码时只裁剪完整配对，避免按过期版面猜测缺失的题目。
        const crops = scanned.some(anchor => anchor.end) ? paired
            : planPageAnswerCrops(sources.crops, anchors, sources.markers, targetPage, prepared.width, prepared.height);
        const { sheet } = await apiClient.post<{ sheet: ExamAnswerSheet }>(`/api/exams/${paper.id}/answer-sheets`, {
            page: targetPage,
            image: photoDataUrl(prepared.canvas),
            width: prepared.width,
            height: prepared.height,
            anchors,
            crops: crops.map((crop) => ({ questionId: crop.questionId, image: cropAnswerDataUrl(prepared.imageData, crop), source: "qr" })),
        }, { timeout: 120000 });
        mergeSheet(sheet);
        setMessage(crops.length > 0
            ? messages.uploaded.replace("{page}", String(targetPage)).replace("{count}", String(crops.length))
            : `${messages.uploaded.replace("{page}", String(targetPage)).replace("{count}", "0")} ${messages.noMarker}`);
        return sheet;
    };

    const handleFiles = async (files: FileList | null) => {
        if (!files || files.length === 0) return;
        setBusy(true);
        try {
            const photos: Blob[] = [];
            for (const file of Array.from(files)) {
                const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
                if (isPdf) photos.push(...await renderPdfPageBlobs(file));
                else photos.push(file);
            }
            setPendingCount(photos.length);
            setMessage(messages.processing.replace("{count}", String(photos.length)));
            // 逐页更新本批已保存列表，避免同一闭包内连续无二维码照片都分配到同一页号
            let currentSheets = sheets;
            let done = 0;
            let failed = 0;
            for (const photo of photos) {
                try {
                    const sheet = await uploadPhoto(photo, currentSheets);
                    if (!sheet) {
                        failed += 1;
                        continue;
                    }
                    currentSheets = [...currentSheets.filter((candidate) => candidate.page !== sheet.page), sheet].sort((a, b) => a.page - b.page);
                    done += 1;
                } catch {
                    failed += 1;
                }
            }
            if (failed > 0) setMessage(messages.uploadPartial.replace("{done}", String(done)).replace("{failed}", String(failed)));
        } catch {
            setMessage(messages.uploadFailed);
        } finally {
            await onChanged();
            setBusy(false);
        }
    };

    const deleteSheet = async (sheet: ExamAnswerSheet) => {
        if (!(await confirmDialog(messages.deleteSheetConfirm.replace("{page}", String(sheet.page)), { destructive: true }))) return;
        try {
            await apiClient.delete(`/api/exams/${paper.id}/answer-sheets?sheetId=${encodeURIComponent(sheet.id)}`);
            setSheets((previous) => previous.filter((candidate) => candidate.id !== sheet.id));
            setMessage(messages.sheetDeleted);
            if (manual?.sheetId === sheet.id) setManual(null);
            await onChanged();
        } catch {
            setMessage(messages.deleteFailed);
        }
    };

    const saveManual = async (region: ImageRegion) => {
        if (!manual || !manualSheet) return;
        setManualSaving(true);
        try {
            const image = await cropRegionFromDataUrl(manualSheet.image, region);
            const { crops } = await apiClient.patch<{ crops: ExamAnswerSheet["crops"] }>(`/api/exams/${paper.id}/answer-sheets`, {
                sheetId: manualSheet.id,
                crops: [{ questionId: manual.questionId, image, source: "manual" }],
            });
            setSheets((previous) => previous.map((sheet) => sheet.id === manualSheet.id ? { ...sheet, crops } : sheet));
            setMessage(messages.cropSaved);
            setManual(null);
            await onChanged();
        } catch {
            setMessage(messages.cropFailed);
        } finally {
            setManualSaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
            <DialogContent className="max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{messages.title}</DialogTitle>
                </DialogHeader>
                <p className="text-sm text-muted-foreground">{messages.hint}</p>
                <div className="flex flex-wrap items-center gap-2">
                    {/* 相机入口单独使用 capture=environment，手机可直接唤起后置摄像头 */}
                    <input
                        ref={cameraInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="hidden"
                        onChange={(event) => { void handleFiles(event.target.files); event.target.value = ""; }}
                    />
                    <input
                        ref={inputRef}
                        type="file"
                        accept="image/*,application/pdf,.pdf"
                        multiple
                        className="hidden"
                        onChange={(event) => { void handleFiles(event.target.files); event.target.value = ""; }}
                    />
                    <Button size="sm" disabled={busy || grading} onClick={() => cameraInputRef.current?.click()}>
                        <Camera className="mr-2 h-4 w-4" />
                        {messages.takePhoto}
                    </Button>
                    <Button size="sm" disabled={busy || grading} onClick={() => inputRef.current?.click()}>
                        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}
                        {grading ? t.exam.aiGrading : busy ? messages.processing.replace("{count}", String(pendingCount)) : messages.addPhotos}
                    </Button>
                    <span className="text-xs text-muted-foreground">{messages.totalCrops.replace("{count}", String(croppedQuestions.length)).replace("{total}", String(readyQuestions.length))}</span>
                </div>
                {message && <p className="rounded-md border bg-muted/30 p-2 text-sm">{message}</p>}

                {sheets.length > 0 && (
                    <div className="space-y-2">
                        {sheets.map((sheet) => (
                            <div key={sheet.id} className="flex items-center gap-3 rounded-md border p-2">
                                <img src={sheet.image} alt={messages.pageLabel.replace("{page}", String(sheet.page))} className="h-16 w-16 shrink-0 rounded border object-cover" />
                                <div className="min-w-0 flex-1">
                                    <p className="text-sm font-medium">{messages.pageLabel.replace("{page}", String(sheet.page))}</p>
                                    <p className="text-xs text-muted-foreground">{messages.pageCrops.replace("{count}", String(sheet.crops.length))}</p>
                                </div>
                                <Button disabled={busy || grading || manualSaving} variant="ghost" size="sm" className="text-red-600 dark:text-red-400" onClick={() => { void deleteSheet(sheet); }}>
                                    <Trash2 className="mr-1 h-4 w-4" />
                                    {messages.deleteSheet}
                                </Button>
                            </div>
                        ))}
                    </div>
                )}

                {missingQuestions.length > 0 && (
                    <div className="space-y-2">
                        <p className="text-sm font-medium">{messages.missingQuestions}</p>
                        {sheets.length === 0 && <p className="text-xs text-muted-foreground">{messages.selectSheetFirst}</p>}
                        <div className="flex flex-wrap gap-2">
                            {missingQuestions.map((question) => (
                                <Button
                                    key={question.id}
                                    variant="outline"
                                    size="sm"
                                    disabled={busy || grading || manualSaving || sheets.length === 0}
                                    onClick={() => setManual({ questionId: question.id, sheetId: manual?.questionId === question.id && manualSheet ? manualSheet.id : sheets[0].id })}
                                >
                                    {question.order}. {messages.manualCrop}
                                </Button>
                            ))}
                        </div>
                        {manual && manualSheet && manualQuestion && (
                            <div className="space-y-2">
                                <label className="flex items-center gap-2 text-sm">
                                    {messages.selectSheet}
                                    <select
                                        className="rounded-md border bg-background px-2 py-1 text-base md:text-sm"
                                        value={manualSheet.id}
                                        onChange={(event) => setManual({ questionId: manual.questionId, sheetId: event.target.value })}
                                    >
                                        {sheets.map((sheet) => (
                                            <option key={sheet.id} value={sheet.id}>{messages.pageLabel.replace("{page}", String(sheet.page))}</option>
                                        ))}
                                    </select>
                                </label>
                                <ManualAnswerCrop
                                    key={`${manualQuestion.id}-${manualSheet.id}`}
                                    sheet={manualSheet}
                                    questionNumber={manualQuestion.order}
                                    saving={manualSaving || busy || !!grading}
                                    onConfirm={saveManual}
                                />
                                <Button variant="ghost" size="sm" onClick={() => setManual(null)} disabled={manualSaving}>{t.exam.cancel}</Button>
                            </div>
                        )}
                    </div>
                )}

                {paper.questions.length > 0 && !paper.questions.some((question) => parsePrintRegions(question.qrMarkers)) && (
                    <p className="rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-2 text-xs text-amber-800 dark:text-amber-200">
                        {messages.noMarkerHint}
                    </p>
                )}
            </DialogContent>
        </Dialog>
    );
}
