import { describe, expect, it } from 'vitest';
import { formatWeeklyLearningReport } from '@/lib/stats/weekly-report';
import type { AnalyticsData, WeakTagItem } from '@/types/api';

const baseAnalytics: AnalyticsData = {
    totalErrors: 25,
    newCount: 6,
    reviewingCount: 4,
    masteredCount: 15,
    masteryRate: 60,
    subjectStats: [],
    mistakeStatusStats: [],
    errorTypeStats: [],
    difficultyStarsStats: [],
    activityData: [
        { date: '2026-12-01', count: 5, added: 5, mastered: 1 },
        { date: '2026-12-06', count: 1, added: 1, mastered: 1 },
        { date: '2026-12-07', count: 2, added: 2, mastered: 0 },
        { date: '2026-12-08', count: 0, added: 0, mastered: 2 },
        { date: '2026-12-09', count: 3, added: 3, mastered: 1 },
        { date: '2026-12-10', count: 1, added: 1, mastered: 0 },
        { date: '2026-12-11', count: 2, added: 2, mastered: 1 },
        { date: '2026-12-12', count: 1, added: 1, mastered: 1 },
    ],
    range: '30d',
    granularity: 'day',
};

const sampleWeakTags: WeakTagItem[] = [
    { tag: '一元二次方程', tagSet: 'default', subjectId: 'math', subjectName: '数学', total: 8, unmastered: 5, recentAttempted: 4, recentCorrect: 1, recentErrorRate: 0.75, unmasteredRatio: 0.625 },
    { tag: '全等三角形', tagSet: 'default', subjectId: 'math', subjectName: '数学', total: 6, unmastered: 3, recentAttempted: 3, recentCorrect: 1, recentErrorRate: 0.67, unmasteredRatio: 0.5 },
    { tag: '二次函数', tagSet: 'default', subjectId: 'math', subjectName: '数学', total: 5, unmastered: 2, recentAttempted: 2, recentCorrect: 1, recentErrorRate: 0.5, unmasteredRatio: 0.4 },
    { tag: '圆的性质', tagSet: 'default', subjectId: 'math', subjectName: '数学', total: 4, unmastered: 1, recentAttempted: 1, recentCorrect: 0, recentErrorRate: 1, unmasteredRatio: 0.25 },
];

describe('formatWeeklyLearningReport (#259)', () => {
    it('formats Chinese weekly report with last 7 days totals and top 3 weak tags', () => {
        const text = formatWeeklyLearningReport({
            analytics: baseAnalytics,
            weakTags: sampleWeakTags,
            subjectName: '数学',
            language: 'zh',
        });

        expect(text).toContain('本周学习简报（数学）');
        expect(text).toContain('2026-12-06 ~ 2026-12-12');
        expect(text).toContain('近 7 天新增错题：10 题｜新掌握：6 题');
        expect(text).toContain('累计错题：25 题｜已掌握：15 题（掌握率 60%）｜待复习：10 题');
        expect(text).toContain('1. 一元二次方程（未掌握 5 题）');
        expect(text).toContain('3. 二次函数（未掌握 2 题）');
        expect(text).not.toContain('圆的性质');
    });

    it('formats English report gracefully when weak tags are empty', () => {
        const text = formatWeeklyLearningReport({
            analytics: baseAnalytics,
            weakTags: [],
            language: 'en',
        });

        expect(text).toContain('Weekly Learning Report (All Subjects)');
        expect(text).toContain('Added (last 7d): 10 | Newly mastered: 6');
        expect(text).toContain('Top weak topics: None');
    });
});
