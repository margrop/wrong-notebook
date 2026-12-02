/**
 * 分页相关常量配置
 */

/** 默认每页显示条数 */
export const DEFAULT_PAGE_SIZE = 18;

/** 每页最大显示条数 */
export const MAX_PAGE_SIZE = 1000;

/** 每页最小显示条数 */
export const MIN_PAGE_SIZE = 1;

/** 分页器最多显示的页码按钮数 */
export const MAX_VISIBLE_PAGES = 5;

/** 错题列表可选每页条数；大页配合 content-visibility 延迟渲染屏幕外的卡片 */
export const PAGE_SIZE_OPTIONS = [18, 50, 100, 200] as const;
/** 超过该条数时启用分段渲染，避免一次布局全部卡片 */
export const DEFERRED_RENDER_THRESHOLD = 36;
/** 每页条数的本地记忆键 */
export const PAGE_SIZE_STORAGE_KEY = "error-list-page-size";

/** 把用户输入的跳页值夹紧到 1~总页数；非法输入返回当前页 */
export function clampPage(value: number, totalPages: number, currentPage: number): number {
    if (!Number.isFinite(value) || totalPages < 1) return currentPage;
    return Math.min(totalPages, Math.max(1, Math.trunc(value)));
}

/** 解析并校验每页条数，只接受 PAGE_SIZE_OPTIONS 中的值 */
export function parsePageSizeOption(raw: string | null): number | null {
    if (!raw) return null;
    const value = Number(raw);
    return PAGE_SIZE_OPTIONS.includes(value as (typeof PAGE_SIZE_OPTIONS)[number]) ? value : null;
}

/** 打印预览获取所有数据的 pageSize */
export const PRINT_PREVIEW_PAGE_SIZE = 200;


