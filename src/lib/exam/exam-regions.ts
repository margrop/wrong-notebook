/**
 * 试卷打印版面中的题目区域：页号 + 归一化坐标（x/y/w/h，0~1）。
 * 归一化坐标与具体纸张/DPI 无关；扫描端可按页面尺寸还原。
 */

export interface PrintRegionFragment {
    /** 从 1 开始的内容页号 */
    page: number;
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface MeasuredQuestionRect {
    questionId: string;
    /** 相对试卷内容区顶部的像素偏移 */
    top: number;
    /** 相对试卷内容区左侧的像素偏移 */
    left: number;
    width: number;
    height: number;
}

/** A4 纸扣除 15mm 页边距后的可打印区域 */
export const A4_PRINT_CONTENT_MM = { width: 180, height: 267 } as const;

/** CSS 像素与毫米的换算（96 DPI） */
export const CSS_PX_PER_MM = 96 / 25.4;

/** 打印页内容区宽度（CSS px），用于把屏幕测量的题目矩形换算成打印页归一化坐标 */
export const A4_PRINT_CONTENT_WIDTH_PX = A4_PRINT_CONTENT_MM.width * CSS_PX_PER_MM;

/** 打印页内容区高度（CSS px），用于把连续版面切成页 */
export const A4_PRINT_CONTENT_HEIGHT_PX = A4_PRINT_CONTENT_MM.height * CSS_PX_PER_MM;

/** 单题最多保留的跨页片段数；超出说明版面异常，避免备份无限膨胀 */
export const MAX_PRINT_REGION_FRAGMENTS = 20;

/**
 * 把一道题在连续版面中的矩形切成逐页片段。
 * 页边界按 A4 内容区高度计算，跨页题得到多个片段。
 */
export function splitQuestionPrintRegion(
    rect: MeasuredQuestionRect,
    sheetWidth: number,
    pageHeight: number = A4_PRINT_CONTENT_HEIGHT_PX,
): PrintRegionFragment[] {
    if (sheetWidth <= 0 || pageHeight <= 0 || rect.height <= 0 || rect.width <= 0) return [];
    const startPage = Math.floor(rect.top / pageHeight) + 1;
    const endPage = Math.floor((rect.top + rect.height - 1) / pageHeight) + 1;
    const fragments: PrintRegionFragment[] = [];
    for (let page = startPage; page <= endPage && fragments.length < MAX_PRINT_REGION_FRAGMENTS; page += 1) {
        const pageTop = (page - 1) * pageHeight;
        const segmentStart = Math.max(rect.top, pageTop);
        const segmentEnd = Math.min(rect.top + rect.height, pageTop + pageHeight);
        const segmentHeight = segmentEnd - segmentStart;
        if (segmentHeight <= 0) continue;
        fragments.push({
            page,
            x: Math.min(1, Math.max(0, rect.left / sheetWidth)),
            y: Math.min(1, Math.max(0, (segmentStart - pageTop) / pageHeight)),
            w: Math.min(1, Math.max(0, rect.width / sheetWidth)),
            h: Math.min(1, Math.max(0, segmentHeight / pageHeight)),
        });
    }
    return fragments;
}

/** 把测量结果批量转成按题的区域；无有效片段的题不写入 */
export function computeQuestionPrintRegions(
    rects: MeasuredQuestionRect[],
    sheetWidth: number,
    pageHeight: number = A4_PRINT_CONTENT_HEIGHT_PX,
): Array<{ questionId: string; fragments: PrintRegionFragment[] }> {
    return rects
        .map((rect) => ({ questionId: rect.questionId, fragments: splitQuestionPrintRegion(rect, sheetWidth, pageHeight) }))
        .filter((entry) => entry.fragments.length > 0);
}

/** 序列化为数据库/备份中的 JSON 字符串；空片段返回 null */
export function serializePrintRegions(fragments: PrintRegionFragment[]): string | null {
    if (fragments.length === 0) return null;
    return JSON.stringify(fragments.slice(0, MAX_PRINT_REGION_FRAGMENTS));
}

function isFragment(value: unknown): value is PrintRegionFragment {
    if (typeof value !== "object" || value === null) return false;
    const fragment = value as Record<string, unknown>;
    return Number.isInteger(fragment.page) && (fragment.page as number) >= 1
        && typeof fragment.x === "number" && Number.isFinite(fragment.x)
        && typeof fragment.y === "number" && Number.isFinite(fragment.y)
        && typeof fragment.w === "number" && Number.isFinite(fragment.w) && fragment.w > 0
        && typeof fragment.h === "number" && Number.isFinite(fragment.h) && fragment.h > 0
        && fragment.x >= 0 && fragment.x <= 1 && fragment.y >= 0 && fragment.y <= 1
        && fragment.w <= 1 && fragment.h <= 1;
}

/** 解析已存的区域 JSON；格式不合法时返回 null（按无区域处理） */
export function parsePrintRegions(raw: string | null | undefined): PrintRegionFragment[] | null {
    if (!raw) return null;
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > MAX_PRINT_REGION_FRAGMENTS) return null;
        if (!parsed.every(isFragment)) return null;
        return parsed;
    } catch {
        return null;
    }
}
