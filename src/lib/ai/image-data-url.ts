/** 图片 data URL 或纯 base64 载荷的解析结果 */
export interface ImagePayload {
    mimeType: string;
    data: string;
}

/**
 * 解析图片 data URL（data:image/png;base64,...）与纯 base64 载荷。
 * 类型优先级：data URL 声明 > 调用方传入的 mimeType > image/jpeg；
 * 正则兼容 `+`、`-`、`.` 等 MIME 子类型字符（如 image/svg+xml、image/x-png）。
 */
export function parseImagePayload(base64: string, fallbackMimeType?: string): ImagePayload {
    const match = base64.match(/^data:([^;]+);base64,([\s\S]*)$/);
    if (match) return { mimeType: match[1].toLowerCase(), data: match[2] };
    return { mimeType: (fallbackMimeType || 'image/jpeg').toLowerCase(), data: base64 };
}
