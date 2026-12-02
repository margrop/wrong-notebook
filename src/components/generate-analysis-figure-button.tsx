"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Shapes } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { ApiError, apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { useRunningTask } from "@/lib/hooks/use-running-task";

/** 从 ApiError 的附加数据中取字符串字段；数据为外部响应，先确认对象再按字段读取 */
function errorStringField(value: unknown, key: string): string {
    if (typeof value !== "object" || value === null || !(key in value)) return "";
    const field: unknown = (value as Record<string, unknown>)[key];
    return typeof field === "string" ? field : "";
}

interface GenerateAnalysisFigureButtonProps {
    errorItemId: string;
    /** 生成并保存后回调新的解析配图（解析不需要配图时为 null；服务端已写库） */
    onDone: (analysisFigureSvg: string | null) => void;
    /** 刷新后等待的任务结束时重新加载页面数据 */
    onReload?: () => void;
}

/** 按题目与解析让 AI 判断解析是否需要配图，并生成/清除解析配图 */
export function GenerateAnalysisFigureButton({ errorItemId, onDone, onReload }: GenerateAnalysisFigureButtonProps) {
    const { t } = useLanguage();
    const [running, setRunning] = useState(false);
    const target = `error-item:${errorItemId}:analysis-figure`;
    const { running: backgroundRunning, refresh } = useRunningTask(target);
    const initiatedHere = useRef(false);
    const wasRunning = useRef(false);

    useEffect(() => {
        if (backgroundRunning) {
            wasRunning.current = true;
            return;
        }
        if (wasRunning.current) {
            wasRunning.current = false;
            if (!initiatedHere.current && onReload) void onReload();
        }
    }, [backgroundRunning, onReload]);

    const handleClick = async () => {
        setRunning(true);
        initiatedHere.current = true;
        try {
            const updated = await apiClient.post<{ analysisFigureSvg: string | null }>(
                `/api/error-items/${errorItemId}/analysis-figure`, {}, { recoverable: true }
            );
            onDone(updated.analysisFigureSvg);
            if (!updated.analysisFigureSvg) toast.info(t.figure.analysisFigureEmpty);
        } catch (error) {
            if (error instanceof ApiError && error.status === 409 && errorStringField(error.data, "code") === "TASK_ALREADY_RUNNING") {
                toast.info(t.errors.TASK_ALREADY_RUNNING);
                initiatedHere.current = false;
                await refresh();
            } else {
                const code = errorStringField(error instanceof ApiError ? error.data : null, "message");
                const mapped = (t.errors as Record<string, unknown>)[code];
                frontendLogger.error('[GenerateAnalysisFigure]', 'Failed to generate analysis figure', { code });
                toast.error(code === "NO_ANALYSIS" ? t.figure.analysisFigureNoAnalysis : typeof mapped === "string" ? mapped : t.figure.analysisFigureFailed);
            }
        } finally {
            setRunning(false);
        }
    };

    const busy = running || Boolean(backgroundRunning);
    return (
        <Button variant="outline" size="sm" onClick={handleClick} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Shapes className="mr-2 h-4 w-4" />}
            {t.figure.analysisFigure}
        </Button>
    );
}
