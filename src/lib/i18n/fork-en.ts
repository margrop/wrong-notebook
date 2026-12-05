import type { DeepPartial } from '@/lib/i18n/overrides';
import type { Translations } from '@/lib/translations';

/** fork 自有英文文案：与 fork-zh.ts 的 key 保持一致 */
export const forkEn: DeepPartial<Translations> = {
    app: {
        title: 'Study Notes · Practice & Review',
        subtitle: 'Turn every mistake into confidence',
    },
    pageTitle: {
        base: 'Study Notes',
    },
};
