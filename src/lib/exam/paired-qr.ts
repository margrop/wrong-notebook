import { applyHomography, homographyToQuad, MAX_ANSWER_CROP_SIDE_PX, QR_QUIET_ZONE_MODULES, toPixelAnchor } from "./exam-answer-crop";
import type { AnswerCropQuad, NormalizedQrAnchor, PhotoPoint, PhotoQuad } from "./exam-answer-crop";
import { A4_PRINT_CONTENT_MM } from "./exam-regions";

const SIDE_MARGIN_MM = 15;

// 在纸面坐标中外扩，斜拍时上下两端按各自的透视比例换算，超出照片时沿原边截断。
function extendSides(quad: PhotoQuad, width: number, height: number): PhotoQuad {
    const transform = homographyToQuad(A4_PRINT_CONTENT_MM.width, 1, quad);
    if (!transform) return quad;
    function clip(from: PhotoPoint, to: PhotoPoint) {
        const delta = vector(from, to);
        let t = 1;
        for (const axis of ["x", "y"] as const) {
            const limit = axis === "x" ? width : height;
            if (to[axis] < 0 || to[axis] > limit) {
                const boundary = to[axis] < 0 ? 0 : limit;
                if (delta[axis] === 0) return from;
                t = Math.min(t, (boundary - from[axis]) / delta[axis]);
            }
        }
        return t > 0 ? { x: from.x + delta.x * t, y: from.y + delta.y * t } : from;
    }
    const left = -SIDE_MARGIN_MM;
    const right = A4_PRINT_CONTENT_MM.width + SIDE_MARGIN_MM;
    // 防止极端透视下外扩范围越过投影的消失线。
    const safe = (x: number) => [0, 1].every(y => 1 + transform[6] * x + transform[7] * y > 1e-8);
    if (!safe(left) || !safe(right)) return quad;
    return {
        topLeft: clip(quad.topLeft, applyHomography(transform, left, 0)),
        bottomLeft: clip(quad.bottomLeft, applyHomography(transform, left, 1)),
        topRight: clip(quad.topRight, applyHomography(transform, right, 0)),
        bottomRight: clip(quad.bottomRight, applyHomography(transform, right, 1)),
    };
}

export type ScannedAnchor = NormalizedQrAnchor & { end?: true };

function vector(a: PhotoPoint, b: PhotoPoint) {
    return { x: b.x - a.x, y: b.y - a.y };
}

function cross(a: PhotoPoint, b: PhotoPoint) {
    return a.x * b.y - a.y * b.x;
}

// 从黑色数据区外推到静区边缘，分别取两枚码的水平、垂直边方向。
function edges(anchor: NormalizedQrAnchor, end: boolean) {
    const { topLeft, topRight, bottomLeft, bottomRight } = anchor.corners;
    const x = end ? vector(bottomLeft, bottomRight) : vector(topLeft, topRight);
    const y = end ? vector(topLeft, bottomLeft) : vector(topRight, bottomRight);
    const corner = end ? bottomLeft : topRight;
    const k = (end ? -1 : 1) * QR_QUIET_ZONE_MODULES / anchor.moduleCount;
    return { x, y, point: { x: corner.x + k * (x.x - y.x), y: corner.y + k * (x.y - y.y) } };
}

// 两条边的交点必须在预期方向上，排除反向、近乎平行和退化的二维码。
function intersect(a: PhotoPoint, u: PhotoPoint, b: PhotoPoint, v: PhotoPoint) {
    const det = cross(u, v);
    if (Math.abs(det) < 0.3 * Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || !det) return null;
    const t = cross(vector(a, b), v) / det;
    if (t < 1 || cross(vector(a, b), u) / det < 1) return null;
    return { x: a.x + t * u.x, y: a.y + t * u.y };
}

/** 同一张照片内按题号配对，不依赖打印时保存的页号和坐标。 */
export function pairedCrops(anchors: ScannedAnchor[], width: number, height: number): AnswerCropQuad[] {
    const crops: AnswerCropQuad[] = [];
    for (const questionId of new Set(anchors.map(a => a.questionId))) {
        const pair = anchors.filter(a => a.questionId === questionId);
        const start = pair.find(a => !a.end);
        const end = pair.find(a => a.end);
        if (pair.length !== 2 || !start || !end) continue;
        const a = edges(toPixelAnchor(start, width, height), false);
        const b = edges(toPixelAnchor(end, width, height), true);
        const topRight = a.point;
        const bottomLeft = b.point;
        const topLeft = intersect(topRight, vector(a.x, { x: 0, y: 0 }), bottomLeft, vector(b.y, { x: 0, y: 0 }));
        const bottomRight = intersect(bottomLeft, b.x, topRight, a.y);
        if (!topLeft || !bottomRight) continue;
        const original = { topLeft, topRight, bottomRight, bottomLeft };
        if (Object.values(original).some(p => p.x < -2 || p.y < -2 || p.x > width + 2 || p.y > height + 2)) continue;
        const quad = extendSides(original, width, height);
        const length = (p: PhotoPoint, q: PhotoPoint) => Math.hypot(p.x - q.x, p.y - q.y);
        const w = (length(quad.topLeft, quad.topRight) + length(quad.bottomLeft, quad.bottomRight)) / 2;
        const h = (length(quad.topLeft, quad.bottomLeft) + length(quad.topRight, quad.bottomRight)) / 2;
        const scale = Math.min(1, MAX_ANSWER_CROP_SIDE_PX / Math.max(w, h));
        crops.push({ questionId, quad, width: Math.round(w * scale), height: Math.round(h * scale) });
    }
    return crops;
}
