import type { DeepPartial } from '@/lib/i18n/overrides';
import type { Translations } from '@/lib/translations';

/** fork 自有中文文案：只覆盖需要改动的 key，改动品牌名只需改这里 */
export const forkZh: DeepPartial<Translations> = {
    app: {
        title: '拾错本 · 错题练习与复习',
        subtitle: '把每道错题，变成下一次的把握',
    },
    pageTitle: {
        base: '拾错本',
    },
};
