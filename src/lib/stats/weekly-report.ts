import type { AnalyticsData, WeakTagItem } from '@/types/api';

export interface WeeklyReportInput {
    analytics: AnalyticsData;
    weakTags?: WeakTagItem[];
    subjectName?: string;
    language: 'zh' | 'en';
}

/**
 * 基于当前错题统计与薄弱知识点数据，拼接适合发到家庭群的纯文本“本周学习简报”。
 * 不依赖额外后端接口，也不消耗 AI 额度。
 */
export function formatWeeklyLearningReport({
    analytics,
    weakTags = [],
    subjectName,
    language,
}: WeeklyReportInput): string {
    const recentEntries = analytics.granularity === 'day'
        ? analytics.activityData.slice(-7)
        : analytics.activityData.slice(-1);
    const recentAdded = recentEntries.reduce((sum, item) => sum + (item.added || 0), 0);
    const recentMastered = recentEntries.reduce((sum, item) => sum + (item.mastered || 0), 0);
    const pendingCount = analytics.newCount + analytics.reviewingCount;
    const topWeak = weakTags.slice(0, 3);

    const dateRange = recentEntries.length >= 2
        ? `${recentEntries[0].date} ~ ${recentEntries[recentEntries.length - 1].date}`
        : recentEntries[0]?.date ?? '';

    if (language === 'en') {
        const scopeLabel = subjectName ? ` (${subjectName})` : ' (All Subjects)';
        const lines = [
            `Weekly Learning Report${scopeLabel}`,
            ...(dateRange ? [`Period: ${dateRange}`] : []),
            `- Added (last 7d): ${recentAdded} | Newly mastered: ${recentMastered}`,
            `- Total: ${analytics.totalErrors} | Mastered: ${analytics.masteredCount} (${analytics.masteryRate}%) | Pending review: ${pendingCount}`,
        ];
        if (topWeak.length > 0) {
            const formatted = topWeak
                .map((item, i) => `${i + 1}. ${item.tag} (${item.unmastered} unmastered)`)
                .join('; ');
            lines.push(`- Top weak topics: ${formatted}`);
        } else {
            lines.push('- Top weak topics: None');
        }
        return lines.join('\n');
    }

    const scopeLabel = subjectName ? `（${subjectName}）` : '（全部学科）';
    const lines = [
        `本周学习简报${scopeLabel}`,
        ...(dateRange ? [`统计周期：${dateRange}`] : []),
        `- 近 7 天新增错题：${recentAdded} 题｜新掌握：${recentMastered} 题`,
        `- 累计错题：${analytics.totalErrors} 题｜已掌握：${analytics.masteredCount} 题（掌握率 ${analytics.masteryRate}%）｜待复习：${pendingCount} 题`,
    ];
    if (topWeak.length > 0) {
        const formatted = topWeak
            .map((item, i) => `${i + 1}. ${item.tag}（未掌握 ${item.unmastered} 题）`)
            .join('；');
        lines.push(`- 最薄弱知识点 Top ${topWeak.length}：${formatted}`);
    } else {
        lines.push('- 最薄弱知识点：暂无明显薄弱项');
    }
    return lines.join('\n');
}
