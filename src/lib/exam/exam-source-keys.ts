/**
 * 组卷选题来源 key（前后端共用，不依赖服务端模块）。
 */
export const ERROR_ITEMS_EXAM_SOURCE = 'error-items';
export const BANK_EXAM_SOURCE = 'question-bank';

export const EXAM_SOURCE_KEYS = [ERROR_ITEMS_EXAM_SOURCE, BANK_EXAM_SOURCE] as const;
export type ExamSourceKey = (typeof EXAM_SOURCE_KEYS)[number];
