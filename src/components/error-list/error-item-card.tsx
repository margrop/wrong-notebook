"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { DifficultyStars } from "@/components/difficulty-stars";
import { QuestionSummary } from "@/components/error-list/question-summary";
import { MASTERY_STATUS_BORDER, MasteryStatusBadge } from "@/components/mastery-status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuestionNo } from "@/contexts/QuestionNumberingContext";
import { useQuestionTypes } from "@/lib/hooks/use-question-types";
import { questionTypeDisplayName } from "@/lib/question/custom-question-type";
import { QUESTION_TYPE_NAMES_EN, QUESTION_TYPE_NAMES_ZH } from "@/lib/question/question-type";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { formatDateTime } from "@/lib/date-time";
import { getItemTags } from "@/lib/tags/item-tags";
import { getMistakeStatusLabel } from "@/lib/question/mistake-status";
import type { ErrorItemSummary } from "@/types/api";

/** 卡片默认显示的知识点个数，其余折叠 */
const VISIBLE_TAGS = 3;
/** 题干摘要的最大字数 */
const SUMMARY_LENGTH = 96;

interface ErrorItemCardProps {
    item: ErrorItemSummary;
    selectMode: boolean;
    selected: boolean;
    onToggleSelect: () => void;
    selectedTag: string | null;
    onTagClick: (tag: string) => void;
    /** 点击进入详情页前触发，用于同步记录锚点与连续核对队列 */
    onOpenDetail?: (itemId: string) => void;
    /** 一键标熟/取消标熟；只读错题本不传入 */
    onToggleMastered?: (itemId: string, mastered: boolean) => Promise<void>;
    /** 返回列表后刚定位到的卡片高亮提示 */
    highlighted?: boolean;
}

/** 错题列表中的一张卡片：移动端聚焦题干与核心标签，隐藏无图占位与次要元数据 */
export function ErrorItemCard({ item, selectMode, selected, onToggleSelect, selectedTag, onTagClick, onOpenDetail, onToggleMastered, highlighted = false }: ErrorItemCardProps) {
    const { t, language } = useLanguage();
    const questionNo = useQuestionNo()(item);
    const { timeZone } = useTimeZone();
    const { types: customTypes } = useQuestionTypes();
    const [tagsExpanded, setTagsExpanded] = useState(false);
    const [imageFailed, setImageFailed] = useState(false);
    const [togglingMastered, setTogglingMastered] = useState(false);
    const tags = getItemTags(item);
    const hiddenCount = tags.length - VISIBLE_TAGS;
    const status = item.masteryStatus ?? "new";
    // 卡片缩略图走原图接口，浏览器只加载进入视口的图片；更新时间保证换图后缓存失效
    const imageUrl = `/api/error-items/${encodeURIComponent(item.id)}/image?v=${new Date(item.updatedAt).getTime()}`;

    return (
        <div className="relative h-full animate-in fade-in duration-300">
            {/* 选择模式下的复选框 */}
            {selectMode && (
                <div
                    className="absolute top-2 left-2 z-10"
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggleSelect(); }}
                >
                    <Checkbox
                        checked={selected}
                        aria-label={t.questionSimilarity.selectQuestion.replace("{id}", questionNo || item.id)}
                        className="h-5 w-5 border-2 bg-background shadow-sm"
                    />
                </div>
            )}
            <Link
                href={selectMode ? "#" : `/error-items/${item.id}`}
                className="block h-full"
                onClick={(e) => {
                    if (selectMode) {
                        e.preventDefault();
                        onToggleSelect();
                        return;
                    }
                    onOpenDetail?.(item.id);
                }}
            >
                {/* 悬浮只用中性色（浮起、加深阴影、灰底、加深上右下边框），左侧状态色条保持不变 */}
                <Card className={`flex h-full flex-col cursor-pointer gap-1.5 rounded-2xl border-l-4 pt-3 sm:gap-2 sm:pt-4 transition-all duration-200 hover:-translate-y-1 hover:bg-muted/60 hover:shadow-lg ${MASTERY_STATUS_BORDER[status]} ${selectMode && selected ? "ring-2 ring-primary" : highlighted ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "hover:border-y-foreground/25 hover:border-r-foreground/25"}`}>
                    <CardHeader className="pb-0">
                        <div className={`flex justify-between items-start ${selectMode ? "pl-7" : ""}`}>
                            <div className="flex items-center gap-1.5">
                                <MasteryStatusBadge status={status} />
                                {!selectMode && onToggleMastered && ((item.masterySource === "manual" && status === "mastered") || status !== "mastered") && (
                                    <button
                                        type="button"
                                        disabled={togglingMastered}
                                        data-testid="card-toggle-mastered"
                                        title={item.masterySource === "manual" && status === "mastered" ? t.mastery.unmarkMastered : t.mastery.markMastered}
                                        aria-label={item.masterySource === "manual" && status === "mastered" ? t.mastery.unmarkMastered : t.mastery.markMastered}
                                        onClick={async (e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (togglingMastered) return;
                                            setTogglingMastered(true);
                                            try {
                                                await onToggleMastered(item.id, !(item.masterySource === "manual" && status === "mastered"));
                                            } finally {
                                                setTogglingMastered(false);
                                            }
                                        }}
                                        className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-background/80 px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:bg-muted hover:text-foreground disabled:opacity-50"
                                    >
                                        {togglingMastered
                                            ? <Loader2 className="h-3 w-3 animate-spin" />
                                            : item.masterySource === "manual" && status === "mastered"
                                                ? <RotateCcw className="h-3 w-3" />
                                                : <CheckCircle2 className="h-3 w-3" />}
                                        <span>{item.masterySource === "manual" && status === "mastered" ? t.mastery.unmarkMastered : t.mastery.markMastered}</span>
                                    </button>
                                )}
                            </div>
                            <span className="flex items-center gap-2 text-xs text-muted-foreground">
                                {typeof item.masteryProbability === "number" && (
                                    <span className="hidden sm:inline" title={t.mastery.probability}>{Math.round(item.masteryProbability * 100)}%</span>
                                )}
                                {questionNo && <span className="hidden font-mono sm:inline">{questionNo}</span>}
                                {formatDateTime(item.createdAt, "MM/dd", timeZone)}
                            </span>
                        </div>
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col">
                        <QuestionSummary text={item.questionText} maxLength={SUMMARY_LENGTH} className="min-h-[3rem] text-sm line-clamp-4 sm:min-h-[3.75rem] sm:line-clamp-3" />
                        {item.hasFigure && !imageFailed ? (
                            <img
                                src={imageUrl}
                                alt={t.notebook.figurePreview}
                                loading="lazy"
                                decoding="async"
                                className="mt-2 h-24 w-full rounded-lg bg-muted object-cover"
                                onError={() => setImageFailed(true)}
                            />
                        ) : (
                            /* 移动端隐藏无图占位框，释放纵向空间展示更多题干；桌面端保留等高占位保证网格整齐 */
                            <div className="mt-2 hidden h-24 w-full items-center justify-center rounded-lg border border-dashed border-muted-foreground/20 bg-muted/40 text-xs text-muted-foreground sm:flex">
                                {t.notebook.noFigure}
                            </div>
                        )}
                        <div className="mt-3 hidden flex-wrap items-center gap-2 sm:flex">
                            {item.questionType && (
                                <Badge variant="outline" className="text-xs bg-background">
                                    {questionTypeDisplayName(item.questionType, customTypes, language, language === "zh" ? QUESTION_TYPE_NAMES_ZH : QUESTION_TYPE_NAMES_EN)}
                                </Badge>
                            )}
                            <Badge variant="secondary" className="text-xs">
                                {getMistakeStatusLabel(item.mistakeStatus, language)}
                            </Badge>
                            <DifficultyStars value={item.difficultyStars} showUnrated={false} />
                        </div>
                        {tags.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-1.5 sm:mt-3 sm:gap-2">
                                {(tagsExpanded ? tags : tags.slice(0, VISIBLE_TAGS)).map((tag, index) => (
                                    <Badge
                                        key={tag}
                                        variant={selectedTag === tag ? "default" : "outline"}
                                        className={`text-xs cursor-pointer transition-colors ${!tagsExpanded && index >= 2 ? "hidden sm:inline-flex" : ""} ${selectedTag === tag ? "" : "bg-background hover:border-foreground/40 hover:bg-foreground/10"}`}
                                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onTagClick(tag); }}
                                    >
                                        {tag}
                                    </Badge>
                                ))}
                                {hiddenCount > 0 && (
                                    <Badge
                                        variant="secondary"
                                        className="hidden text-xs cursor-pointer hover:bg-secondary/80 transition-colors sm:inline-flex"
                                        title={tagsExpanded
                                            ? (t.notebooks?.collapseTagsTooltip || "Click to collapse")
                                            : (t.notebooks?.expandTagsTooltip || "Click to expand {count} tags").replace("{count}", hiddenCount.toString())}
                                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setTagsExpanded(!tagsExpanded); }}
                                    >
                                        {tagsExpanded
                                            ? (t.notebooks?.collapseTags || "Collapse")
                                            : (t.notebooks?.expandTags || "+{count} more").replace("{count}", hiddenCount.toString())}
                                    </Badge>
                                )}
                            </div>
                        )}
                    </CardContent>
                </Card>
            </Link>
        </div>
    );
}
