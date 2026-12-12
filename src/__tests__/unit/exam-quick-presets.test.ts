import { describe, expect, it } from 'vitest';
import {
    applyExamQuickPreset,
    DEFAULT_EXAM_FORM_PREFERENCES,
    EXAM_QUICK_PRESETS,
} from '@/lib/exam/exam-form-preferences';

describe('exam quick presets (#253)', () => {
    it('包含 3 个常用周末出卷模板', () => {
        expect(EXAM_QUICK_PRESETS.map((p) => p.id)).toEqual([
            'unmastered_original',
            'last_wrong_original',
            'weak_variant',
        ]);
    });

    it('应用“近期未掌握（原题 10 道）”模板正确设置原题直出、未掌握、10道、均衡抽取', () => {
        const next = applyExamQuickPreset(DEFAULT_EXAM_FORM_PREFERENCES, 'unmastered_original');
        expect(next).toMatchObject({
            source: 'error-items',
            mode: 'original',
            scope: 'unmastered',
            count: 10,
            lastResult: 'any',
            balanceByTag: true,
        });
    });

    it('应用“上次答错重练（原题 10 道）”模板正确设置原题直出与上次答错', () => {
        const next = applyExamQuickPreset(DEFAULT_EXAM_FORM_PREFERENCES, 'last_wrong_original');
        expect(next).toMatchObject({
            source: 'error-items',
            mode: 'original',
            scope: 'all',
            count: 10,
            lastResult: 'wrong',
        });
    });

    it('应用“薄弱巩固变式（变式 10 道）”模板正确设置举一反三、未掌握、均衡抽取', () => {
        const next = applyExamQuickPreset(DEFAULT_EXAM_FORM_PREFERENCES, 'weak_variant');
        expect(next).toMatchObject({
            source: 'error-items',
            mode: 'generate',
            scope: 'unmastered',
            count: 10,
            lastResult: 'any',
            balanceByTag: true,
        });
    });
});
