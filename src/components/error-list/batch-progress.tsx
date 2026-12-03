"use client";

import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useLanguage } from "@/contexts/LanguageContext";

interface BatchProgressProps {
    done: number;
    total: number;
    running: boolean;
    cancelled: boolean;
    failedCount: number;
    onCancel?: () => void;
    onRetry?: () => void;
}

/** 大规模批量操作的进度、取消与失败重试入口；总数超过单次接口上限时按批推进 */
export function BatchProgress({ done, total, running, cancelled, failedCount, onCancel, onRetry }: BatchProgressProps) {
    const { t } = useLanguage();
    if (total === 0) return null;

    const percent = total > 0 ? Math.round((done / total) * 100) : 0;
    const text = t.notebook.batchProgress
        .replace("{done}", String(done))
        .replace("{total}", String(total));

    return (
        <div className="space-y-2 rounded-md border bg-muted/30 p-3">
            <div className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2">
                    {running && <Loader2 className="h-4 w-4 animate-spin" />}
                    {text}
                </span>
                <span className="text-xs text-muted-foreground">{percent}%</span>
            </div>
            <Progress value={percent} />
            {cancelled && <p className="text-xs text-muted-foreground">{t.notebook.batchCancelled}</p>}
            {failedCount > 0 && (
                <p className="text-xs text-muted-foreground">
                    {t.notebook.batchFailedCount.replace("{count}", String(failedCount))}
                </p>
            )}
            <div className="flex flex-wrap gap-2">
                {running && onCancel && (
                    <Button variant="outline" size="sm" onClick={onCancel}>
                        {t.notebook.batchCancel}
                    </Button>
                )}
                {!running && failedCount > 0 && onRetry && (
                    <Button variant="outline" size="sm" onClick={onRetry}>
                        {t.notebook.batchRetry}
                    </Button>
                )}
            </div>
        </div>
    );
}
