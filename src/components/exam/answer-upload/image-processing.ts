/**
 * 试卷作答照片的浏览器端处理：加载照片、检测定位二维码、按配准结果透视切图。
 * jsQR 一次只解一个二维码，扫描后把已识别的区域涂白再继续，直到找全本页的定位标记。
 */
import jsQR from "jsqr";
import { getPdfjsDefaultParams, loadPdfjsBrowser } from "@/lib/import/file-parsers/pdf/load-pdfjs";
import { MAX_SCAN_PAGES_PER_IMPORT, renderPdfPages } from "@/lib/import/file-parsers/pdf/render-pages";
import type { PdfDocumentProxyLike } from "@/lib/import/file-parsers/pdf/render-pages";
import { parseExamQuestionQrPayload } from "@/lib/exam/exam-qr";
import { MAX_ANSWER_CROP_SIDE_PX, warpQuadrilateral } from "@/lib/exam/exam-answer-crop";
import type { AnswerCropQuad, NormalizedQrAnchor, PhotoQuad } from "@/lib/exam/exam-answer-crop";

/** 照片最长边上限：兼顾二维码可读性与上传体积 */
export const MAX_PHOTO_SIDE_PX = 2400;

const MAX_QR_PER_PHOTO = 50;
const JPEG_QUALITY = 0.85;

export interface PreparedPhoto {
    canvas: HTMLCanvasElement;
    imageData: ImageData;
    width: number;
    height: number;
}

/** 读取照片并按最长边缩放到可处理尺寸；返回画布与像素数据供扫码、切图共用 */
export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
    const objectUrl = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.decoding = "async";
        image.src = objectUrl;
        await image.decode();
        const scale = Math.min(1, MAX_PHOTO_SIDE_PX / Math.max(image.naturalWidth, image.naturalHeight));
        const width = Math.max(1, Math.round(image.naturalWidth * scale));
        const height = Math.max(1, Math.round(image.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("PHOTO_CANVAS_UNAVAILABLE");
        context.drawImage(image, 0, 0, width, height);
        return { canvas, imageData: context.getImageData(0, 0, width, height), width, height };
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

function normalizeQuad(points: { x: number; y: number }[], width: number, height: number): PhotoQuad {
    const [topLeft, topRight, bottomRight, bottomLeft] = points.map((point) => ({
        x: Math.min(1, Math.max(0, point.x / width)),
        y: Math.min(1, Math.max(0, point.y / height)),
    }));
    return { topLeft, topRight, bottomRight, bottomLeft };
}

/** 把二维码外接矩形区域涂白，避免下一次扫描重复识别同一码 */
function maskQuadrilateral(data: Uint8ClampedArray, width: number, height: number, quad: PhotoQuad): void {
    const padding = 2;
    const minX = Math.max(0, Math.floor(Math.min(quad.topLeft.x, quad.topRight.x, quad.bottomRight.x, quad.bottomLeft.x) - padding));
    const maxX = Math.min(width - 1, Math.ceil(Math.max(quad.topLeft.x, quad.topRight.x, quad.bottomRight.x, quad.bottomLeft.x) + padding));
    const minY = Math.max(0, Math.floor(Math.min(quad.topLeft.y, quad.topRight.y, quad.bottomRight.y, quad.bottomLeft.y) - padding));
    const maxY = Math.min(height - 1, Math.ceil(Math.max(quad.topLeft.y, quad.topRight.y, quad.bottomRight.y, quad.bottomLeft.y) + padding));
    for (let y = minY; y <= maxY; y += 1) {
        for (let x = minX; x <= maxX; x += 1) {
            const offset = (y * width + x) * 4;
            data[offset] = 255;
            data[offset + 1] = 255;
            data[offset + 2] = 255;
            data[offset + 3] = 255;
        }
    }
}

/** 扫描照片中本卷的全部定位二维码；每次识别后涂白该区域再继续 */
export function scanExamQrAnchors(imageData: ImageData, paperId: string): NormalizedQrAnchor[] {
    const working = new Uint8ClampedArray(imageData.data);
    const anchors: NormalizedQrAnchor[] = [];
    for (let attempt = 0; attempt < MAX_QR_PER_PHOTO; attempt += 1) {
        const decoded = jsQR(working, imageData.width, imageData.height, { inversionAttempts: "attemptBoth" });
        if (!decoded) break;
        const { topLeftCorner, topRightCorner, bottomRightCorner, bottomLeftCorner } = decoded.location;
        const points = [topLeftCorner, topRightCorner, bottomRightCorner, bottomLeftCorner].map((point) => ({ x: point.x, y: point.y }));
        const pixelQuad: PhotoQuad = { topLeft: points[0], topRight: points[1], bottomRight: points[2], bottomLeft: points[3] };
        maskQuadrilateral(working, imageData.width, imageData.height, pixelQuad);
        const parsed = parseExamQuestionQrPayload(decoded.data);
        if (!parsed || parsed.paperId !== paperId) continue;
        const moduleCount = 17 + decoded.version * 4;
        anchors.push({ questionId: parsed.questionId, corners: normalizeQuad(points, imageData.width, imageData.height), moduleCount });
    }
    return anchors;
}

/** 扫描版 PDF 逐页渲染为 JPEG Blob；每页按 4096 长边限制渲染后交给照片处理流程 */
export async function renderPdfPageBlobs(file: Blob): Promise<Blob[]> {
    const pdfjs = await loadPdfjsBrowser();
    const data = new Uint8Array(await file.arrayBuffer());
    const doc = await pdfjs.getDocument({ data, ...getPdfjsDefaultParams(), verbosity: 0 }).promise;
    const pages = Array.from({ length: Math.min(doc.numPages, MAX_SCAN_PAGES_PER_IMPORT) }, (_, index) => index + 1);
    const rendered = await renderPdfPages(doc as unknown as PdfDocumentProxyLike, {
        pages,
        limits: { maxLongEdge: 4096, maxPixels: 2560 * 1920, maxBytes: 3 * 1024 * 1024, startQuality: 0.92, minQuality: 0.85 },
    });
    return Promise.all(rendered.map(async (page) => {
        const response = await fetch(page.dataUrl);
        return response.blob();
    }));
}

/** 整页照片压缩为 JPEG data URI */
export function photoDataUrl(canvas: HTMLCanvasElement): string {
    return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

/** 按配准四边形透视裁剪出作答区域，输出 JPEG data URI */
export function cropAnswerDataUrl(imageData: ImageData, crop: AnswerCropQuad): string {
    const warped = warpQuadrilateral(
        { data: imageData.data, width: imageData.width, height: imageData.height, channels: 4 },
        crop.quad,
        crop.width,
        crop.height,
    );
    const canvas = document.createElement("canvas");
    canvas.width = crop.width;
    canvas.height = crop.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("CROP_CANVAS_UNAVAILABLE");
    const output = context.createImageData(crop.width, crop.height);
    output.data.set(warped);
    context.putImageData(output, 0, 0);
    return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

/** 在整页照片上按归一化矩形裁出作答区域（人工框选） */
export async function cropRegionFromDataUrl(imageDataUrl: string, region: { x: number; y: number; width: number; height: number }): Promise<string> {
    const image = new Image();
    image.decoding = "async";
    image.src = imageDataUrl;
    await image.decode();
    const sourceX = region.x * image.naturalWidth;
    const sourceY = region.y * image.naturalHeight;
    const sourceWidth = Math.max(1, region.width * image.naturalWidth);
    const sourceHeight = Math.max(1, region.height * image.naturalHeight);
    const scale = Math.min(1, MAX_ANSWER_CROP_SIDE_PX / Math.max(sourceWidth, sourceHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sourceWidth * scale));
    canvas.height = Math.max(1, Math.round(sourceHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("CROP_CANVAS_UNAVAILABLE");
    context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}
