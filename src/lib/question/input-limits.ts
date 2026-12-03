/**
 * 题目入库字段的长度与格式上限。HTTP 校验、MCP 工具和保存逻辑共用，
 * 避免把可执行协议或超大字符串写入数据库。
 */

/** 原题图片的最大字符数（与前端上传上限一致） */
export const MAX_ORIGINAL_IMAGE_URL_LENGTH = 20 * 1024 * 1024;

/** GeoGebra 演示命令的最大字符数；一段演示通常只有数十字 */
export const MAX_GEOGEBRA_COMMANDS_LENGTH = 50_000;

/** 位图 Data URI：只接收 PNG/JPEG/WebP/GIF/AVIF，不接收可执行脚本的 SVG */
const BITMAP_DATA_URI = /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/;

/** 站内相对路径：以单个 / 开头，禁止协议相对地址 //host 与查询/片段 */
const SITE_RELATIVE_PATH = /^\/(?!\/)[^\s?#]*$/;

/**
 * 校验原题图片地址：空串表示无图；否则必须是位图 Data URI 或站内相对路径。
 * 拒绝 javascript:、data:image/svg+xml、任意外链等可能被 <img src> 直接渲染的值。
 */
export function isValidOriginalImageUrl(raw: unknown): boolean {
    if (typeof raw !== "string") return false;
    const value = raw.trim();
    if (value.length === 0) return true;
    if (value.length > MAX_ORIGINAL_IMAGE_URL_LENGTH) return false;
    return BITMAP_DATA_URI.test(value) || SITE_RELATIVE_PATH.test(value);
}
