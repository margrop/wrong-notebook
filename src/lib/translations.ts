import { applyOverrides, deepMerge } from './i18n/apply-overrides';
import { en } from './i18n/en';
import { TRANSLATION_OVERRIDES } from './i18n/overrides';
import { zh } from './i18n/zh';

export { applyOverrides, deepMerge };

export type Language = 'zh' | 'en';

/** 界面文案的结构，以英文版为准 */
export type Translations = typeof en;

export const translations = {
    en: applyOverrides(en, TRANSLATION_OVERRIDES.en),
    zh: applyOverrides(zh, TRANSLATION_OVERRIDES.zh),
};
