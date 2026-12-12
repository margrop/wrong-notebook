/** 配图比例按题目保存，100% 保持原有显示尺寸。 */
export const DEFAULT_FIGURE_SCALE = 100;
export const MIN_FIGURE_SCALE = 10;
export const MAX_FIGURE_SCALE = 200;

/** 配图显示来源：AI 重绘、识别裁剪的原图，或用户手动上传的清晰配图 */
export const FIGURE_SOURCES = ['svg', 'image', 'upload', 'none'] as const;
export type FigureSource = typeof FIGURE_SOURCES[number];

/** 校验配图来源取值；未知值按旧数据回退到 svg */
export function isValidFigureSource(value: unknown): value is FigureSource {
    return typeof value === 'string' && (FIGURE_SOURCES as readonly string[]).includes(value);
}

/** 兼容旧数据与旧备份：未知来源或对应图片缺失时回退为可显示的来源 */
export function normalizeFigureSource(
    value: unknown,
    images: { svg?: string | null; image?: string | null; upload?: string | null },
): FigureSource {
    const source = isValidFigureSource(value) ? value : 'svg';
    if (source === 'none') return 'none';
    if (source === 'upload' && images.upload) return 'upload';
    if (source === 'image' && images.image) return 'image';
    if (images.svg) return 'svg';
    if (images.image) return 'image';
    if (images.upload) return 'upload';
    return 'svg';
}

export const FIGURE_ALIGNS = ['left', 'center', 'right'] as const;
export type FigureAlign = typeof FIGURE_ALIGNS[number];
export const DEFAULT_FIGURE_ALIGN: FigureAlign = 'center';

export function isValidFigureScale(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value)
        && value >= MIN_FIGURE_SCALE && value <= MAX_FIGURE_SCALE;
}

/** 兼容旧数据和缺少比例字段的备份。 */
export function normalizeFigureScale(value: unknown): number {
    return isValidFigureScale(value) ? value : DEFAULT_FIGURE_SCALE;
}

export function isValidFigureAlign(value: unknown): value is FigureAlign {
    return typeof value === 'string' && (FIGURE_ALIGNS as readonly string[]).includes(value);
}

/** 兼容旧数据和缺少位置字段的备份。 */
export function normalizeFigureAlign(value: unknown): FigureAlign {
    return isValidFigureAlign(value) ? value : DEFAULT_FIGURE_ALIGN;
}
