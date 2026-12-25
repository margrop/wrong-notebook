"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Loader2, CheckCircle, BookOpen, Clock, RefreshCw, Inbox, Copy, Check } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { AnalyticsData, type WeakTagsData } from "@/types/api";
import { copyText } from "@/lib/clipboard";
import { formatWeeklyLearningReport } from "@/lib/stats/weekly-report";
import { useStatsData } from "@/lib/hooks/use-stats-data";
import { StatCard } from "./stat-card";
import { StatsEmpty, StatsError } from "./stats-state";
import { WeakTagsCard } from "./weak-tags-card";
import { MasteryProgressBar } from "./mastery-progress-bar";
import dynamic from "next/dynamic";

const WrongAnswerCharts = dynamic(() => import("./wrong-answer-charts").then((m) => m.WrongAnswerCharts), { ssr: false });

interface WrongAnswerStatsProps {
    url: string;
    /** 薄弱知识点排行接口地址 */
    weakTagsUrl: string;
    /** 当前选中的错题本 id；选中时待复习 / 复习中 / 已掌握卡片链接到对应筛选的错题列表 */
    subjectId?: string;
}

export function WrongAnswerStats({ url, weakTagsUrl, subjectId }: WrongAnswerStatsProps) {
    const { t, language } = useLanguage();
    const { data, loading, error, reload } = useStatsData<AnalyticsData>(url);
    const { data: weakTagsData } = useStatsData<WeakTagsData>(weakTagsUrl);
    const [reportCopied, setReportCopied] = useState(false);

    if (loading) {
        return (
            <div className="flex justify-center p-8">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    if (error) {
        return <StatsError onRetry={reload} />;
    }

    if (!data || data.totalErrors === 0) {
        return (
            <StatsEmpty
                icon={Inbox}
                title={t.statsState?.wrongEmptyTitle || "No wrong answers yet"}
                description={t.statsState?.wrongEmptyDesc || "Wrong answers you record will appear here."}
                action={
                    <Button asChild variant="outline" size="sm">
                        <Link href="/">{t.statsState?.goToHome || "Go to Home"}</Link>
                    </Button>
                }
            />
        );
    }

    const masteryHref = (status: 'new' | 'reviewing' | 'mastered') =>
        subjectId ? `/notebooks/${subjectId}?mastery=${status}` : undefined;

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-2xl font-bold tracking-tight">
                    {t.wrongAnswerStats.title}
                </h2>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                        const text = formatWeeklyLearningReport({
                            analytics: data,
                            weakTags: weakTagsData?.weakTags ?? [],
                            subjectName: weakTagsData?.subjectName,
                            language,
                        });
                        const ok = await copyText(text, (fallback) =>
                            window.prompt(t.wrongAnswerStats.copyWeeklyReportManual, fallback),
                        );
                        if (ok) {
                            setReportCopied(true);
                            setTimeout(() => setReportCopied(false), 2000);
                        }
                    }}
                >
                    {reportCopied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
                    {reportCopied ? t.wrongAnswerStats.weeklyReportCopied : t.wrongAnswerStats.copyWeeklyReport}
                </Button>
            </div>

            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <StatCard
                    title={t.wrongAnswerStats.totalErrors}
                    value={data.totalErrors}
                    description={t.wrongAnswerStats.totalErrorsDesc}
                    icon={BookOpen}
                />
                <StatCard
                    title={t.wrongAnswerStats.new}
                    value={data.newCount}
                    description={t.wrongAnswerStats.newDesc}
                    icon={Clock}
                    href={masteryHref('new')}
                    aria-label={t.wrongAnswerStats.viewNew}
                />
                <StatCard
                    title={t.wrongAnswerStats.reviewing}
                    value={data.reviewingCount}
                    description={t.wrongAnswerStats.reviewingDesc}
                    icon={RefreshCw}
                    href={masteryHref('reviewing')}
                    aria-label={t.wrongAnswerStats.viewReviewing}
                />
                <StatCard
                    title={t.wrongAnswerStats.mastered}
                    value={data.masteredCount}
                    description={`${t.wrongAnswerStats.masteryRate}: ${data.masteryRate}%`}
                    icon={CheckCircle}
                    href={masteryHref('mastered')}
                    aria-label={t.wrongAnswerStats.viewMastered}
                />
            </div>

            {/* 三段式进度条：待复习 / 复习中 / 已掌握 */}
            <MasteryProgressBar
                total={data.totalErrors}
                newCount={data.newCount}
                reviewingCount={data.reviewingCount}
                masteredCount={data.masteredCount}
            />

            {/* 薄弱知识点排行：概览与进度条下方、图表上方 */}
            <WeakTagsCard url={weakTagsUrl} />

            {/* 图表区：科目分布 / 趋势 / 错因分布 */}
            <WrongAnswerCharts data={data} />
        </div>
    );
}
