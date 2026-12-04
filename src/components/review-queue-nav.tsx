"use client";

import { useEffect } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ReviewQueuePosition } from "@/lib/navigation/review-queue";
import { cn } from "@/lib/utils";

interface ReviewQueueNavProps {
    position: ReviewQueuePosition;
    onNavigate: (targetId: string) => void;
    className?: string;
}

function isEditableElement(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

/** 连续核对导航条：在详情页或校对页直接切换上一题/下一题，桌面端支持 Alt + ←/→ 快捷键 */
export function ReviewQueueNav({ position, onNavigate, className }: ReviewQueueNavProps) {
    const { t } = useLanguage();
    const { index, total, prevId, nextId } = position;

    useEffect(() => {
        if (total <= 1) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            if (isEditableElement(event.target)) return;
            if (event.key === "ArrowLeft" && prevId) {
                event.preventDefault();
                onNavigate(prevId);
            } else if (event.key === "ArrowRight" && nextId) {
                event.preventDefault();
                onNavigate(nextId);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [total, prevId, nextId, onNavigate]);

    if (total <= 1) return null;

    const label = t.detail.queuePosition
        .replace("{current}", String(index + 1))
        .replace("{total}", String(total));

    return (
        <div className={cn("inline-flex items-center gap-1 rounded-lg border bg-card/80 p-0.5", className)} data-testid="review-queue-nav">
            <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2"
                disabled={!prevId}
                onClick={() => prevId && onNavigate(prevId)}
                title={t.detail.prevItemShortcut}
                aria-label={t.detail.prevItem}
            >
                <ChevronLeft className="h-4 w-4" />
                <span className="hidden sm:inline">{t.detail.prevItem}</span>
            </Button>
            <span className="px-1.5 text-xs font-medium tabular-nums text-muted-foreground" aria-live="polite">
                {label}
            </span>
            <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2"
                disabled={!nextId}
                onClick={() => nextId && onNavigate(nextId)}
                title={t.detail.nextItemShortcut}
                aria-label={t.detail.nextItem}
            >
                <span className="hidden sm:inline">{t.detail.nextItem}</span>
                <ChevronRight className="h-4 w-4" />
            </Button>
        </div>
    );
}
