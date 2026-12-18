"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Shuffle, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import type { ErrorItemSummary, PaginatedResponse } from "@/types/api";

interface NotebookQuickPracticeProps {
    notebookId: string;
}

/** 提炼纯文本题干摘要，去掉多余换行与 Markdown 标记，供快速选题目卡片展示 */
function summarizeQuestion(text?: string | null): string {
    if (!text) return "";
    return text.replace(/\s+/g, " ").trim().slice(0, 80);
}

/**
 * 错题本内「AI 举一反三」快速开练区：
 * 拉取当前错题本未掌握错题，支持一键随机抽题或点选具体错题直接进入变式练习。
 */
export function NotebookQuickPractice({ notebookId }: NotebookQuickPracticeProps) {
    const { t } = useLanguage();
    const router = useRouter();
    const [candidates, setCandidates] = useState<ErrorItemSummary[] | null>(null);

    useEffect(() => {
        let cancelled = false;
        const params = new URLSearchParams({
            subjectId: notebookId,
            page: "1",
            pageSize: "12",
        });
        apiClient.get<PaginatedResponse<ErrorItemSummary>>(`/api/error-items/list?${params.toString()}`)
            .then((res) => {
                if (cancelled) return;
                const unmastered = res.items.filter((item) => item.masteryStatus !== "mastered");
                setCandidates(unmastered.length > 0 ? unmastered : res.items);
            })
            .catch((error) => {
                if (!cancelled) {
                    setCandidates([]);
                    frontendLogger.error("[NotebookQuickPractice]", "Failed to load practice candidates", { error, notebookId });
                }
            });
        return () => { cancelled = true; };
    }, [notebookId]);

    const visibleCandidates = useMemo(() => (candidates ?? []).slice(0, 4), [candidates]);

    const startRandomPractice = () => {
        if (!candidates || candidates.length === 0) return;
        const picked = candidates[Math.floor(Math.random() * candidates.length)];
        router.push(`/practice?id=${picked.id}`);
    };

    return (
        <Card className="rounded-2xl border-primary/20 bg-primary/[0.02]">
            <CardContent className="space-y-4 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                        <h3 className="flex items-center gap-2 text-base font-semibold">
                            <Sparkles className="h-4 w-4 text-primary" />
                            {t.notebooks.study.quickPracticeTitle}
                        </h3>
                        <p className="text-xs text-muted-foreground">{t.notebooks.study.quickPracticeDesc}</p>
                    </div>
                    <Button
                        size="sm"
                        onClick={startRandomPractice}
                        disabled={!candidates || candidates.length === 0}
                    >
                        <Shuffle className="mr-1.5 h-4 w-4" />
                        {t.notebooks.study.quickPracticeRandom}
                    </Button>
                </div>

                {candidates === null ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                        {Array.from({ length: 2 }, (_, idx) => (
                            <div key={idx} className="h-16 animate-pulse rounded-xl bg-muted" />
                        ))}
                    </div>
                ) : visibleCandidates.length === 0 ? (
                    <p className="text-xs text-muted-foreground">{t.notebooks.study.quickPracticeEmpty}</p>
                ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                        {visibleCandidates.map((item) => (
                            <Link
                                key={item.id}
                                href={`/practice?id=${item.id}`}
                                className="group flex items-center justify-between gap-3 rounded-xl border bg-card px-3.5 py-2.5 transition-colors hover:border-primary/40 hover:bg-accent/40"
                            >
                                <div className="min-w-0 flex-1 space-y-1">
                                    <p className="truncate text-sm font-medium text-foreground">
                                        {summarizeQuestion(item.questionText) || `#${item.seqNo ?? item.shortId ?? item.id.slice(0, 6)}`}
                                    </p>
                                    {item.tags && item.tags.length > 0 && (
                                        <div className="flex flex-wrap gap-1">
                                            {item.tags.slice(0, 2).map((tag) => (
                                                <Badge key={tag.name} variant="secondary" className="px-1.5 py-0 text-[11px] font-normal">
                                                    {tag.name}
                                                </Badge>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
                                    {t.notebooks.study.quickPracticeStart}
                                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                                </span>
                            </Link>
                        ))}
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
