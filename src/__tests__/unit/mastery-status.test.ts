import { describe, expect, it } from 'vitest';
import { isMasteryStatus, manualMasteryUpdateData, masteryLevelOf, masteryStatusOf, masteryStatusWhere } from '@/lib/mastery-status';

describe('masteryStatusOf', () => {
    it('没有举一反三记录时为待复习', () => {
        expect(masteryStatusOf(0, null)).toBe('new');
        expect(masteryStatusOf(0, 0.9)).toBe('new');
    });

    it('手动标记状态优先于练习记录与阈值', () => {
        // 兼容未传 masteryLevel 的旧调用方：默认视为已掌握
        expect(masteryStatusOf(0, null, 50, 'manual')).toBe('mastered');
        expect(masteryStatusOf(0, 1, 100, 'manual', 2)).toBe('mastered');
        expect(masteryStatusOf(2, 0.2, 80, 'manual', 2)).toBe('mastered');
        expect(masteryStatusOf(0, null, 50, 'manual', 1)).toBe('reviewing');
        expect(masteryStatusOf(3, 0.9, 50, 'manual', 1)).toBe('reviewing');
        expect(masteryStatusOf(3, 0.9, 50, 'manual', 0)).toBe('new');
    });

    it('有记录且掌握概率低于 50% 时为复习中', () => {
        expect(masteryStatusOf(1, 0.49)).toBe('reviewing');
        // 新记录尚未评估完成时按复习中处理
        expect(masteryStatusOf(2, null)).toBe('reviewing');
    });

    it('有记录且掌握概率达到 50% 时为已掌握', () => {
        expect(masteryStatusOf(1, 0.5)).toBe('mastered');
        expect(masteryStatusOf(3, 0.9)).toBe('mastered');
    });

    it('按用户设置的阈值判断', () => {
        expect(masteryStatusOf(1, 0.79, 80)).toBe('reviewing');
        expect(masteryStatusOf(1, 0.8, 80)).toBe('mastered');
        expect(masteryStatusOf(1, 0.3, 30)).toBe('mastered');
        expect(masteryStatusOf(1, 0.57, 57)).toBe('mastered');
        expect(masteryStatusOf(1, 1, 100)).toBe('mastered');
    });
});

describe('masteryStatusWhere', () => {
    it('默认以 50% 为界，传入阈值时换算为 0~1 的概率，并支持三种手动状态', () => {
        const notManuallySet = { OR: [{ masterySource: null }, { masterySource: { not: 'manual' } }] };
        expect(masteryStatusWhere('mastered')).toEqual({
            OR: [
                { masterySource: 'manual', masteryLevel: 2 },
                {
                    AND: [
                        notManuallySet,
                        { practiceRecords: { some: { result: { not: null } } } },
                        { masteryProbability: { gte: 0.5 } },
                    ],
                },
            ],
        });
        expect(masteryStatusWhere('mastered', 80)).toEqual({
            OR: [
                { masterySource: 'manual', masteryLevel: 2 },
                {
                    AND: [
                        notManuallySet,
                        { practiceRecords: { some: { result: { not: null } } } },
                        { masteryProbability: { gte: 0.8 } },
                    ],
                },
            ],
        });
        expect(masteryStatusWhere('reviewing', 80)).toEqual({
            OR: [
                { masterySource: 'manual', masteryLevel: 1 },
                {
                    AND: [
                        notManuallySet,
                        { practiceRecords: { some: { result: { not: null } } } },
                        { OR: [{ masteryProbability: null }, { masteryProbability: { lt: 0.8 } }] },
                    ],
                },
            ],
        });
        expect(masteryStatusWhere('new')).toEqual({
            OR: [
                { masterySource: 'manual', masteryLevel: 0 },
                {
                    AND: [
                        notManuallySet,
                        { practiceRecords: { none: { result: { not: null } } } },
                    ],
                },
            ],
        });
    });
});

describe('辅助函数', () => {
    it('masteryLevelOf 与 schema 约定一致', () => {
        expect(masteryLevelOf('new')).toBe(0);
        expect(masteryLevelOf('reviewing')).toBe(1);
        expect(masteryLevelOf('mastered')).toBe(2);
    });

    it('isMasteryStatus 只接受三种状态', () => {
        expect(isMasteryStatus('reviewing')).toBe(true);
        expect(isMasteryStatus('1')).toBe(false);
        expect(isMasteryStatus(null)).toBe(false);
    });

    it('manualMasteryUpdateData 为三种状态生成一致的持久化字段', () => {
        const now = new Date('2026-12-20T00:00:00Z');
        expect(manualMasteryUpdateData('new', now)).toEqual({
            masteryLevel: 0,
            masteryProbability: null,
            masteryReason: null,
            masterySource: 'manual',
            masteryEvaluatedAt: now,
        });
        expect(manualMasteryUpdateData('reviewing', now)).toEqual({
            masteryLevel: 1,
            masteryProbability: null,
            masteryReason: null,
            masterySource: 'manual',
            masteryEvaluatedAt: now,
        });
        expect(manualMasteryUpdateData('mastered', now)).toEqual({
            masteryLevel: 2,
            masteryProbability: 1,
            masteryReason: null,
            masterySource: 'manual',
            masteryEvaluatedAt: now,
        });
    });
});
