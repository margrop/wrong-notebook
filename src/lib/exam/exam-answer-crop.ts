/**
 * 试卷拍照批改的作答区域配准与透视裁剪。
 *
 * 打印稿上每题边缘有一个定位二维码（含 2 模块静区）；扫描照片时 jsQR 给出二维码数据区四角。
 * 打印测量同时保存了每题二维码在版面中的归一化矩形（ExamQuestion.qrMarkers）。
 * 以同一页任一二维码为锚点：二维码数据区的像素尺寸除以版面归一化尺寸得到比例，
 * 二维码两条边的方向给出照片内的局部坐标轴，题目区域相对锚点的归一化偏移即可还原到照片像素，
 * 再把四边形透视校正成矩形，得到该题的作答图像。
 */
import { MAX_PRINT_REGION_FRAGMENTS, splitQuestionPrintRegion } from "./exam-regions";
import type { PrintRegionFragment } from "./exam-regions";

export interface PhotoPoint {
    x: number;
    y: number;
}

export interface PhotoQuad {
    topLeft: PhotoPoint;
    topRight: PhotoPoint;
    bottomRight: PhotoPoint;
    bottomLeft: PhotoPoint;
}

/** 扫描到的二维码：四角为照片归一化坐标（0～1），moduleCount 为二维码数据区模块数 */
export interface NormalizedQrAnchor {
    questionId: string;
    corners: PhotoQuad;
    moduleCount: number;
}

/** 二维码四周静区的模块数（与打印端一致） */
export const QR_QUIET_ZONE_MODULES = 2;

/** 二维码数据区最小/最大模块数（版本 1～40） */
export const MIN_QR_MODULE_COUNT = 21;
export const MAX_QR_MODULE_COUNT = 177;

/** 单张切图最长边上限，避免照片分辨率过高导致上传体积与裁剪耗时失控 */
export const MAX_ANSWER_CROP_SIDE_PX = 1200;

/** 整页作答照片与单张切图的 Data URI 长度上限（与上传接口一致） */
export const MAX_ANSWER_SHEET_IMAGE_CHARS = 6_000_000;
export const MAX_ANSWER_CROP_IMAGE_CHARS = 1_500_000;

/** 只接受 base64 位图 Data URI（PNG/JPEG/WebP），拦截 SVG 脚本与外链 */
const ANSWER_IMAGE_DATA_URI = /^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;

export function sanitizeAnswerImage(raw: unknown, maxLength: number): string | null {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (value.length > maxLength) return null;
    return ANSWER_IMAGE_DATA_URI.test(value) ? value : null;
}

/** 二维码数据区占整个二维码（含静区）宽度的比例 */
export function qrDataFraction(moduleCount: number): number {
    return moduleCount / (moduleCount + QR_QUIET_ZONE_MODULES * 2);
}

function isPoint(value: unknown): value is PhotoPoint {
    if (typeof value !== "object" || value === null) return false;
    const point = value as Record<string, unknown>;
    return typeof point.x === "number" && Number.isFinite(point.x)
        && typeof point.y === "number" && Number.isFinite(point.y)
        && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}

function isQuad(value: unknown): value is PhotoQuad {
    if (typeof value !== "object" || value === null) return false;
    const quad = value as Record<string, unknown>;
    return isPoint(quad.topLeft) && isPoint(quad.topRight) && isPoint(quad.bottomRight) && isPoint(quad.bottomLeft);
}

/** 序列化检测到的二维码锚点；空数组返回 null */
export function serializeQrAnchors(anchors: NormalizedQrAnchor[]): string | null {
    if (anchors.length === 0) return null;
    return JSON.stringify(anchors);
}

/** 解析已存的二维码锚点 JSON；格式不合法时返回 null */
export function parseQrAnchors(raw: string | null | undefined): NormalizedQrAnchor[] | null {
    if (!raw) return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) return null;
        const anchors: NormalizedQrAnchor[] = [];
        for (const item of parsed) {
            if (typeof item !== "object" || item === null) return null;
            const anchor = item as Record<string, unknown>;
            if (typeof anchor.questionId !== "string" || !anchor.questionId) return null;
            if (!Number.isInteger(anchor.moduleCount) || (anchor.moduleCount as number) < MIN_QR_MODULE_COUNT || (anchor.moduleCount as number) > MAX_QR_MODULE_COUNT) return null;
            if (!isQuad(anchor.corners)) return null;
            anchors.push({ questionId: anchor.questionId, corners: anchor.corners as PhotoQuad, moduleCount: anchor.moduleCount as number });
        }
        return anchors;
    } catch {
        return null;
    }
}

/** 归一化锚点换算成照片像素坐标 */
export function toPixelAnchor(anchor: NormalizedQrAnchor, width: number, height: number): NormalizedQrAnchor {
    const toPixel = (point: PhotoPoint): PhotoPoint => ({ x: point.x * width, y: point.y * height });
    return {
        questionId: anchor.questionId,
        moduleCount: anchor.moduleCount,
        corners: {
            topLeft: toPixel(anchor.corners.topLeft),
            topRight: toPixel(anchor.corners.topRight),
            bottomRight: toPixel(anchor.corners.bottomRight),
            bottomLeft: toPixel(anchor.corners.bottomLeft),
        },
    };
}

function distance(from: PhotoPoint, to: PhotoPoint): number {
    return Math.hypot(to.x - from.x, to.y - from.y);
}

function averagePoint(points: PhotoPoint[]): PhotoPoint {
    const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), { x: 0, y: 0 });
    return { x: sum.x / points.length, y: sum.y / points.length };
}

export interface AnswerCropQuad {
    questionId: string;
    /** 作答区域在照片中的四边形（像素坐标） */
    quad: PhotoQuad;
    /** 透视校正后的输出宽高（px） */
    width: number;
    height: number;
}

/** 打印测量得到的题目区域（题目区域已含题号行、题干与留白） */
export interface CropQuestionSource {
    questionId: string;
    fragments: PrintRegionFragment[];
}

/** 锚点题目的二维码在打印版面中的矩形 */
export interface AnchorMarkerSource {
    questionId: string;
    marker: PrintRegionFragment;
}

function markerCenter(marker: PrintRegionFragment): PhotoPoint {
    return { x: marker.x + marker.w / 2, y: marker.y + marker.h / 2 };
}

function fragmentCenter(fragment: PrintRegionFragment): PhotoPoint {
    return { x: fragment.x + fragment.w / 2, y: fragment.y + fragment.h / 2 };
}

/** 选择本页离题目最近的二维码锚点；锚点必须在本页有已保存的二维码位置 */
function pickAnchor(
    fragment: PrintRegionFragment,
    anchors: NormalizedQrAnchor[],
    markers: Map<string, PrintRegionFragment>,
    page: number,
): NormalizedQrAnchor | null {
    let best: NormalizedQrAnchor | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const anchor of anchors) {
        const marker = markers.get(anchor.questionId);
        if (!marker || marker.page !== page) continue;
        const target = fragmentCenter(fragment);
        const source = markerCenter(marker);
        const gap = Math.hypot(target.x - source.x, target.y - source.y);
        if (gap < bestDistance) {
            best = anchor;
            bestDistance = gap;
        }
    }
    return best;
}

/** 单题单页片段按锚点还原到照片四边形；比例或锚点异常时返回 null */
function mapFragmentToQuad(
    fragment: PrintRegionFragment,
    anchor: NormalizedQrAnchor,
    marker: PrintRegionFragment,
    maxSide: number,
): AnswerCropQuad | null {
    const fraction = qrDataFraction(anchor.moduleCount);
    const dataWidthNorm = marker.w * fraction;
    const dataHeightNorm = marker.h * fraction;
    if (dataWidthNorm <= 0 || dataHeightNorm <= 0) return null;

    const { topLeft, topRight, bottomRight, bottomLeft } = anchor.corners;
    const topWidth = distance(topLeft, topRight);
    const leftHeight = distance(topLeft, bottomLeft);
    if (topWidth <= 0 || leftHeight <= 0) return null;

    const pxPerNormX = topWidth / dataWidthNorm;
    const pxPerNormY = leftHeight / dataHeightNorm;
    const axisX = { x: (topRight.x - topLeft.x) / topWidth, y: (topRight.y - topLeft.y) / topWidth };
    const axisY = { x: (bottomLeft.x - topLeft.x) / leftHeight, y: (bottomLeft.y - topLeft.y) / leftHeight };
    const center = averagePoint([topLeft, topRight, bottomRight, bottomLeft]);
    const anchorCenter = markerCenter(marker);

    const mapPoint = (point: PhotoPoint): PhotoPoint => {
        const dx = point.x - anchorCenter.x;
        const dy = point.y - anchorCenter.y;
        return {
            x: center.x + axisX.x * dx * pxPerNormX + axisY.x * dy * pxPerNormY,
            y: center.y + axisX.y * dx * pxPerNormX + axisY.y * dy * pxPerNormY,
        };
    };

    const quad: PhotoQuad = {
        topLeft: mapPoint({ x: fragment.x, y: fragment.y }),
        topRight: mapPoint({ x: fragment.x + fragment.w, y: fragment.y }),
        bottomRight: mapPoint({ x: fragment.x + fragment.w, y: fragment.y + fragment.h }),
        bottomLeft: mapPoint({ x: fragment.x, y: fragment.y + fragment.h }),
    };

    const width = fragment.w * pxPerNormX;
    const height = fragment.h * pxPerNormY;
    if (width <= 0 || height <= 0) return null;
    const shrink = Math.min(1, maxSide / Math.max(width, height));
    return {
        questionId: "",
        quad,
        width: Math.max(1, Math.round(width * shrink)),
        height: Math.max(1, Math.round(height * shrink)),
    };
}

/**
 * 按本页检测到的二维码锚点，把每道题在本页的打印区域映射成照片中的作答区域。
 * 只处理 page 与片段页号一致的题目；没有可用锚点的页返回空数组。
 */
export function planPageAnswerCrops(
    questions: CropQuestionSource[],
    anchors: NormalizedQrAnchor[],
    markers: AnchorMarkerSource[],
    page: number,
    photoWidth: number,
    photoHeight: number,
    maxSide: number = MAX_ANSWER_CROP_SIDE_PX,
): AnswerCropQuad[] {
    if (photoWidth <= 0 || photoHeight <= 0) return [];
    const pixelAnchors = anchors.map((anchor) => toPixelAnchor(anchor, photoWidth, photoHeight));
    const markerByQuestion = new Map<string, PrintRegionFragment>();
    for (const { questionId, marker } of markers) {
        if (marker.page === page) markerByQuestion.set(questionId, marker);
    }
    const crops: AnswerCropQuad[] = [];
    for (const question of questions) {
        for (const fragment of question.fragments) {
            if (fragment.page !== page) continue;
            const anchor = pickAnchor(fragment, pixelAnchors, markerByQuestion, page);
            if (!anchor) continue;
            const marker = markerByQuestion.get(anchor.questionId)!;
            const crop = mapFragmentToQuad(fragment, anchor, marker, maxSide);
            if (crop) crops.push({ ...crop, questionId: question.questionId });
        }
    }
    return crops;
}

/** 把打印测量得到的二维码矩形按页切开；跨页的异常二维码取各页片段 */
export function splitQrMarkerRegion(
    questionId: string,
    top: number,
    left: number,
    width: number,
    height: number,
    sheetWidth: number,
    pageHeight: number,
): PrintRegionFragment[] {
    return splitQuestionPrintRegion({ questionId, top, left, width, height }, sheetWidth, pageHeight)
        .slice(0, MAX_PRINT_REGION_FRAGMENTS);
}

/** 8 个系数的透视变换（归一化分母为 1），把目标矩形坐标映射到照片四边形 */
export type Homography = [number, number, number, number, number, number, number, number];

function solveLinearSystem(matrix: number[][], values: number[]): number[] | null {
    const size = values.length;
    const augmented = matrix.map((row, index) => [...row, values[index]]);
    for (let column = 0; column < size; column += 1) {
        let pivot = column;
        for (let row = column + 1; row < size; row += 1) {
            if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivot][column])) pivot = row;
        }
        if (Math.abs(augmented[pivot][column]) < 1e-12) return null;
        if (pivot !== column) [augmented[column], augmented[pivot]] = [augmented[pivot], augmented[column]];
        const divisor = augmented[column][column];
        for (let index = column; index <= size; index += 1) augmented[column][index] /= divisor;
        for (let row = 0; row < size; row += 1) {
            if (row === column) continue;
            const factor = augmented[row][column];
            if (factor === 0) continue;
            for (let index = column; index <= size; index += 1) augmented[row][index] -= factor * augmented[column][index];
        }
    }
    return augmented.map((row) => row[size]);
}

/**
 * 目标矩形 (0,0)-(width,height) 到照片四边形的透视变换。
 * 四个角点对应 topLeft、topRight、bottomRight、bottomLeft。
 */
export function homographyToQuad(width: number, height: number, quad: PhotoQuad): Homography | null {
    if (width <= 0 || height <= 0) return null;
    const targets = [
        { x: 0, y: 0, to: quad.topLeft },
        { x: width, y: 0, to: quad.topRight },
        { x: width, y: height, to: quad.bottomRight },
        { x: 0, y: height, to: quad.bottomLeft },
    ];
    const matrix: number[][] = [];
    const values: number[] = [];
    for (const { x, y, to } of targets) {
        matrix.push([x, y, 1, 0, 0, 0, -to.x * x, -to.x * y]);
        values.push(to.x);
        matrix.push([0, 0, 0, x, y, 1, -to.y * x, -to.y * y]);
        values.push(to.y);
    }
    const solved = solveLinearSystem(matrix, values);
    if (!solved) return null;
    return solved as Homography;
}

/** 按透视变换把目标坐标映射到照片坐标 */
export function applyHomography(homography: Homography, x: number, y: number): PhotoPoint {
    const denominator = homography[6] * x + homography[7] * y + 1;
    if (Math.abs(denominator) < 1e-12) return { x: Number.NaN, y: Number.NaN };
    return {
        x: (homography[0] * x + homography[1] * y + homography[2]) / denominator,
        y: (homography[3] * x + homography[4] * y + homography[5]) / denominator,
    };
}

export interface PixelImage {
    data: ArrayLike<number>;
    width: number;
    height: number;
    /** 通道数，作答图像按 RGBA=4 */
    channels: number;
}

function sampleBilinear(image: PixelImage, x: number, y: number): number[] {
    const clampedX = Math.min(image.width - 1, Math.max(0, x));
    const clampedY = Math.min(image.height - 1, Math.max(0, y));
    const x0 = Math.floor(clampedX);
    const y0 = Math.floor(clampedY);
    const x1 = Math.min(image.width - 1, x0 + 1);
    const y1 = Math.min(image.height - 1, y0 + 1);
    const fx = clampedX - x0;
    const fy = clampedY - y0;
    const channels = image.channels;
    const result: number[] = [];
    const index = (px: number, py: number): number => (py * image.width + px) * channels;
    for (let channel = 0; channel < channels; channel += 1) {
        const top = image.data[index(x0, y0) + channel] * (1 - fx) + image.data[index(x1, y0) + channel] * fx;
        const bottom = image.data[index(x0, y1) + channel] * (1 - fx) + image.data[index(x1, y1) + channel] * fx;
        result.push(top * (1 - fy) + bottom * fy);
    }
    return result;
}

/** 把照片中的四边形透视校正成 width × height 的矩形像素 */
export function warpQuadrilateral(image: PixelImage, quad: PhotoQuad, width: number, height: number): Uint8ClampedArray {
    const output = new Uint8ClampedArray(width * height * image.channels);
    const homography = homographyToQuad(width, height, quad);
    if (!homography) return output;
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const source = applyHomography(homography, x + 0.5, y + 0.5);
            const offset = (y * width + x) * image.channels;
            if (!Number.isFinite(source.x) || !Number.isFinite(source.y)) continue;
            const values = sampleBilinear(image, source.x, source.y);
            for (let channel = 0; channel < image.channels; channel += 1) {
                output[offset + channel] = values[channel];
            }
        }
    }
    return output;
}
