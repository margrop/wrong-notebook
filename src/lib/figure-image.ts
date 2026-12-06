/**
 * 识别时裁剪出的原配图（PNG data URI）的净化与长度限制。前后端共用。
 * 化学结构式等复杂图形用原图显示比 AI 重绘更准确，保存为独立字段便于切换。
 */

/** 单个原配图的最大长度（字符）；兼容未压缩的 1600 像素摄像头裁剪 PNG */
export const MAX_FIGURE_IMAGE_LENGTH = 10 * 1024 * 1024;

/** 识别阶段生成裁剪原配图时的目标上限（字符），控制在常见导出限制以内 */
export const MAX_PREPARED_FIGURE_IMAGE_LENGTH = 2_000_000;

/** 用户上传配图允许更小的压缩体积，但 base64 后可能略超原配图上限 */
export const MAX_UPLOADED_FIGURE_LENGTH = 3_000_000;

import { isMediaRef } from "@/lib/media/refs";

const PNG_DATA_URI = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const UPLOADED_IMAGE_DATA_URI = /^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/;

/** 校验用户上传的配图：PNG/JPEG/WebP data URI 或合法外部媒体引用，不接收可执行脚本的 SVG */
export function sanitizeUploadedFigureImage(raw: unknown, maxLength: number = MAX_UPLOADED_FIGURE_LENGTH): string | null {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (value.length > maxLength) return null;
    if (isMediaRef(value)) return value;
    return UPLOADED_IMAGE_DATA_URI.test(value) ? value : null;
}

/** 只接受 base64 PNG data URI 或合法外部媒体引用，超长或格式不符时返回 null */
export function sanitizeFigureImage(raw: unknown, maxLength: number = MAX_FIGURE_IMAGE_LENGTH): string | null {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (value.length > maxLength) return null;
    if (isMediaRef(value)) return value;
    return PNG_DATA_URI.test(value) ? value : null;
}
