import { forkEn } from '@/lib/i18n/fork-en';
import { forkZh } from '@/lib/i18n/fork-zh';
import type { Translations } from '@/lib/translations';

/** 深度 Partial：只允许覆盖已存在的 key，拼错 key 会在编译期报错 */
export type DeepPartial<T> = {
    [K in keyof T]?: T[K] extends (infer U)[]
        ? U[]
        : T[K] extends Record<string, unknown>
          ? DeepPartial<T[K]>
          : T[K];
};

/**
 * fork 项目的界面文案覆盖。
 * fork 文案维护在 fork-zh.ts / fork-en.ts，这里只做装配，
 * 避免改动上游语言主文件；除这两个模块外只导入类型，防止循环依赖。
 */
export const TRANSLATION_OVERRIDES: { zh?: DeepPartial<Translations>; en?: DeepPartial<Translations> } = {
    zh: forkZh,
    en: forkEn,
};
