"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowRight, BookOpen, CalendarCheck, ListChecks, Target } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAdminViewAs } from "@/contexts/AdminViewAsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import type { Notebook } from "@/types/api";

interface HomeHeroProps {
    notebookCount: number;
    itemCount: number;
    /** 今日待复习的错题数，加载完成前为 null */
    dueCount: number | null;
    /** 从错题本页进入时的目标错题本名称 */
    targetNotebook?: string;
    /** 用户的错题本列表：多本时点击「今日待复习」弹出快捷选本框 */
    notebooks?: Notebook[];
}

const subscribeNothing = () => () => {};

interface StatTileProps {
    href?: string;
    onClick?: () => void;
    icon: LucideIcon;
    label: string;
    value: number | null;
    testId?: string;
}

function StatTile({ href, onClick, icon: Icon, label, value, testId }: StatTileProps) {
    const className = "rounded-xl bg-white/15 px-4 py-3 text-left backdrop-blur-sm transition-colors hover:bg-white/20";
    const content = (
        <>
            <div className="flex items-center gap-1.5 text-xs text-white/75">
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{label}</span>
            </div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{value ?? "–"}</div>
        </>
    );

    if (onClick) {
        return (
            <button type="button" onClick={onClick} data-testid={testId} className={className}>
                {content}
            </button>
        );
    }
    return (
        <Link href={href || "/"} data-testid={testId} className={className}>
            {content}
        </Link>
    );
}

/** 首页顶部欢迎区：问候语 + 错题本/错题数量 + 今日待复习 */
export function HomeHero({ notebookCount, itemCount, dueCount, targetNotebook, notebooks }: HomeHeroProps) {
    const { t, language } = useLanguage();
    const { data: session } = useSession();
    const { viewingAs } = useAdminViewAs();
    const [pickerOpen, setPickerOpen] = useState(false);
    // 问候语依赖本地时间，服务端渲染时返回 null，避免两端渲染不一致
    const hour = useSyncExternalStore(subscribeNothing, () => new Date().getHours(), () => null);

    const greeting = hour === null
        ? t.common.welcome.replace(/[，,\s]+$/, "")
        : hour < 12 ? t.home.greetingMorning
            : hour < 18 ? t.home.greetingAfternoon
                : t.home.greetingEvening;
    const name = viewingAs?.name || viewingAs?.email || session?.user?.name || session?.user?.email || "";

    const hasMultipleNotebooks = (notebooks?.length ?? 0) > 1;
    const singleReviewHref = notebooks && notebooks.length === 1
        ? `/notebooks/${notebooks[0].id}/study?mode=review`
        : "/review";

    return (
        <>
            <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-indigo-500 to-violet-500 p-5 text-white shadow-lg shadow-indigo-500/20 md:p-7">
                <div className="pointer-events-none absolute -right-10 -top-12 h-44 w-44 rounded-full bg-white/10 blur-2xl" />
                <div className="pointer-events-none absolute -bottom-16 right-24 h-40 w-40 rounded-full bg-fuchsia-300/20 blur-2xl" />

                <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
                    <div className="space-y-1.5">
                        <h1 className="text-xl font-bold tracking-tight md:text-2xl">
                            {greeting}{name && `${language === "zh" ? "，" : ", "}${name}`}
                        </h1>
                        <p className="max-w-md text-sm text-white/80">{t.home.heroSubtitle}</p>
                        {targetNotebook && (
                            <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
                                <Target className="h-3.5 w-3.5" />
                                {t.home.targetNotebook.replace("{name}", targetNotebook)}
                            </p>
                        )}
                    </div>

                    <div className="grid grid-cols-3 gap-3 md:w-96">
                        <StatTile href="/notebooks" icon={BookOpen} label={t.home.notebookCount} value={notebookCount} />
                        <StatTile href="/notebooks" icon={ListChecks} label={t.home.itemCount} value={itemCount} />
                        {hasMultipleNotebooks ? (
                            <StatTile
                                onClick={() => setPickerOpen(true)}
                                icon={CalendarCheck}
                                label={t.home.dueCount}
                                value={dueCount}
                                testId="home-due-review-trigger"
                            />
                        ) : (
                            <StatTile
                                href={singleReviewHref}
                                icon={CalendarCheck}
                                label={t.home.dueCount}
                                value={dueCount}
                                testId="home-due-review-trigger"
                            />
                        )}
                    </div>
                </div>
            </section>

            {hasMultipleNotebooks && notebooks && (
                <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
                    <DialogContent className="sm:max-w-md" data-testid="home-review-picker-dialog">
                        <DialogHeader>
                            <DialogTitle>{t.home.reviewPickerTitle}</DialogTitle>
                            <DialogDescription>{t.home.reviewPickerDesc}</DialogDescription>
                        </DialogHeader>
                        <div className="space-y-2 py-2">
                            {notebooks.map((nb) => (
                                <Link
                                    key={nb.id}
                                    href={`/notebooks/${nb.id}/study?mode=review`}
                                    onClick={() => setPickerOpen(false)}
                                    className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3.5 py-2.5 text-sm transition-colors hover:border-primary/50 hover:bg-accent/50"
                                >
                                    <div className="min-w-0">
                                        <p className="truncate font-medium text-foreground">{nb.name}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {t.home.reviewPickerItemCount.replace("{count}", String(nb._count?.errorItems ?? 0))}
                                        </p>
                                    </div>
                                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                                </Link>
                            ))}
                        </div>
                    </DialogContent>
                </Dialog>
            )}
        </>
    );
}
