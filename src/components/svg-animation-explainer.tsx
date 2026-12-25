"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, Clapperboard, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import dynamic from "next/dynamic";

const SvgAnimationPlayer = dynamic(() => import("@/components/svg-animation-player").then((m) => m.SvgAnimationPlayer), { ssr: false });
import { RegenerateVoiceButton } from "@/components/svg-animation/regenerate-voice-button";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient, ApiError } from "@/lib/api-client";
import { getApiErrorMessage, getErrorMessage } from "@/lib/error-message";
import { frontendLogger } from "@/lib/frontend-logger";
import { toast, confirmDialog } from "@/lib/feedback";
import { useRunningTask } from "@/lib/hooks/use-running-task";
import { getEmbeddedNarration } from "@/lib/svg-animation";
import type { Language } from "@/lib/translations";

/** 动画 SVG 较长，AI 通常需要几分钟才能写完，前端等待上限与服务端 AI 请求超时一致 */
const GENERATE_TIMEOUT_MS = 10 * 60 * 1000;
/** 只补写讲解稿，输出较短 */
const NARRATION_TIMEOUT_MS = 5 * 60 * 1000;

interface SvgAnimationExplainerProps {
    errorItemId: string;
    /** 当前界面语言对应的动画 */
    svgAnimation: string | null | undefined;
    /** 另一语言是否已有动画（当前语言未生成时提示切换语言查看） */
    hasOtherLanguage?: boolean;
    /** 生成或删除后回调该语言的新动画（删除后为 null） */
    onChange: (language: Language, svgAnimation: string | null) => void;
    /** 共享只读成员：隐藏生成/重写/删除与语音操作，仅保留播放 */
    readOnly?: boolean;
}

/**
 * 题目的 SVG 动画讲解，按界面语言分别生成和显示：中文界面用中文版动画，英文界面用英文版动画。
 * 未生成时显示生成入口；已生成时可播放/暂停、拖动进度、重新生成和删除（删除需二次确认，只删除当前语言的动画）。
 * 已有动画可单独补写或重写语音讲解稿，画面不变；使用云端语音时可重新生成讲解语音。
 */
export function SvgAnimationExplainer({ errorItemId, svgAnimation, hasOtherLanguage, onChange, readOnly = false }: SvgAnimationExplainerProps) {
    const { t, language } = useLanguage();
    const [generating, setGenerating] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [narrating, setNarrating] = useState(false);
    const [voicing, setVoicing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const hasNarration = useMemo(() => !!svgAnimation && !!getEmbeddedNarration(svgAnimation), [svgAnimation]);

    const generateTarget = `error-item:${errorItemId}:svg-animation:${language}`;
    const narrationTarget = `error-item:${errorItemId}:svg-narration:${language}`;
    const { running: generateRunning, refresh: refreshGenerate } = useRunningTask(generateTarget);
    const { running: narrationRunning, refresh: refreshNarration } = useRunningTask(narrationTarget);

    // 任务从进行中变为结束后重新加载该语言的动画数据（结果已由服务端写入数据库）
    const wasGenerateRunning = useRef(false);
    const wasNarrationRunning = useRef(false);
    useEffect(() => {
        if (generateRunning) {
            wasGenerateRunning.current = true;
            return;
        }
        if (wasGenerateRunning.current) {
            wasGenerateRunning.current = false;
            apiClient.get<{ svgAnimation?: string | null; svgAnimationEn?: string | null }>(`/api/error-items/${errorItemId}`)
                .then((item) => onChange(language, language === 'en' ? item.svgAnimationEn ?? null : item.svgAnimation ?? null))
                .catch((err) => frontendLogger.warn('[SvgAnimation]', 'Failed to reload animation', { error: err }));
        }
    }, [generateRunning, errorItemId, language, onChange]);

    useEffect(() => {
        if (narrationRunning) {
            wasNarrationRunning.current = true;
            return;
        }
        if (wasNarrationRunning.current) {
            wasNarrationRunning.current = false;
            apiClient.get<{ svgAnimation?: string | null; svgAnimationEn?: string | null }>(`/api/error-items/${errorItemId}`)
                .then((item) => onChange(language, language === 'en' ? item.svgAnimationEn ?? null : item.svgAnimation ?? null))
                .catch((err) => frontendLogger.warn('[SvgAnimation]', 'Failed to reload narration', { error: err }));
        }
    }, [narrationRunning, errorItemId, language, onChange]);

    const errorText = (code: string, fallback: string) => {
        const mapped = (t.errors as Record<string, unknown>)[code];
        return typeof mapped === "string" ? mapped : fallback;
    };

    const handleGenerate = async () => {
        setGenerating(true);
        setError(null);
        try {
            const result = await apiClient.post<{ svgAnimation: string }>(`/api/error-items/${errorItemId}/svg-animation`, { language }, { timeout: GENERATE_TIMEOUT_MS, recoverable: true });
            onChange(language, result.svgAnimation);
        } catch (err) {
            if (err instanceof ApiError && err.status === 409 && (err.data as { code?: string })?.code === "TASK_ALREADY_RUNNING") {
                toast.info(t.errors.TASK_ALREADY_RUNNING);
                await refreshGenerate();
            } else {
                const code = getApiErrorMessage(err) || "";
                frontendLogger.error('[SvgAnimation]', 'Failed to generate SVG animation', { code, error: getErrorMessage(err) });
                setError(
                    code === "NO_QUESTION_TEXT" ? t.svgAnimation.noQuestionText
                        : code === "NO_VALID_ANIMATION" ? t.svgAnimation.invalid
                            : errorText(code, t.svgAnimation.failed)
                );
            }
        } finally {
            setGenerating(false);
        }
    };

    const handleNarration = async () => {
        setNarrating(true);
        setError(null);
        try {
            const result = await apiClient.post<{ svgAnimation: string }>(`/api/error-items/${errorItemId}/svg-animation/narration`, { language }, { timeout: NARRATION_TIMEOUT_MS, recoverable: true });
            onChange(language, result.svgAnimation);
            toast.success(t.svgAnimation.narrationDone);
        } catch (err) {
            if (err instanceof ApiError && err.status === 409 && (err.data as { code?: string })?.code === "TASK_ALREADY_RUNNING") {
                toast.info(t.errors.TASK_ALREADY_RUNNING);
                await refreshNarration();
            } else {
                const code = getApiErrorMessage(err) || "";
                frontendLogger.error('[SvgAnimation]', 'Failed to generate SVG narration', { code, error: getErrorMessage(err) });
                setError(code === "NO_VALID_NARRATION" ? t.svgAnimation.narrationInvalid : errorText(code, t.svgAnimation.narrationFailed));
            }
        } finally {
            setNarrating(false);
        }
    };

    const handleDelete = async () => {
        if (!(await confirmDialog(t.svgAnimation.confirmDelete, { destructive: true }))) return;
        setDeleting(true);
        try {
            await apiClient.delete(`/api/error-items/${errorItemId}/svg-animation?language=${language}`);
            onChange(language, null);
            setError(null);
        } catch (err) {
            frontendLogger.error('[SvgAnimation]', 'Failed to delete SVG animation', { error: err instanceof Error ? err.message : String(err) });
            toast.error(t.svgAnimation.deleteFailed);
        } finally {
            setDeleting(false);
        }
    };

    if (!svgAnimation) {
        return (
            <div className="rounded-lg border border-dashed p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Clapperboard className="h-4 w-4" />
                        <span>{t.svgAnimation.title}</span>
                    </div>
                    {!readOnly && (
                        <Button variant="outline" size="sm" onClick={handleGenerate} disabled={generating || !!generateRunning}>
                            {generating || !!generateRunning ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Clapperboard className="mr-2 h-4 w-4" />}
                            {generating || !!generateRunning ? t.svgAnimation.generating : t.svgAnimation.generate}
                        </Button>
                    )}
                </div>
                {error && <p className="text-xs text-destructive mt-2">{error}</p>}
                <p className="text-xs text-muted-foreground mt-2">{hasOtherLanguage ? t.svgAnimation.otherLanguageAvailable : t.svgAnimation.hint}</p>
            </div>
        );
    }

    const busy = generating || !!generateRunning || deleting || narrating || !!narrationRunning || voicing;
    return (
        <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b bg-muted/30">
                <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground">{t.svgAnimation.title}</span>
                    {busy && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
                </div>
                {!readOnly && (
                    <div className="flex flex-wrap items-center gap-1">
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs gap-1"
                            onClick={handleNarration}
                            disabled={busy}
                            title={t.svgAnimation.narrationHint}
                        >
                            {narrating || !!narrationRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AudioLines className="h-3.5 w-3.5" />}
                            <span>{narrating || !!narrationRunning ? t.svgAnimation.narrationGenerating : hasNarration ? t.svgAnimation.narrationRegenerate : t.svgAnimation.narrationGenerate}</span>
                        </Button>
                        <RegenerateVoiceButton svg={svgAnimation} errorItemId={errorItemId} disabled={busy} onBusyChange={setVoicing} />
                        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1" onClick={handleGenerate} disabled={busy}>
                            {generating || !!generateRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                            <span>{generating || !!generateRunning ? t.svgAnimation.generating : t.svgAnimation.regenerate}</span>
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs gap-1 text-destructive hover:text-destructive" onClick={handleDelete} disabled={busy}>
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{t.svgAnimation.delete}</span>
                        </Button>
                    </div>
                )}
            </div>
            {error && <p className="px-3 pt-2 text-xs text-destructive">{error}</p>}
            <div className="p-2 sm:p-3">
                <SvgAnimationPlayer svg={svgAnimation} errorItemId={errorItemId} />
            </div>
        </div>
    );
}
