"use client";

import type { Dispatch, SetStateAction } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import { getProviderDefaultModel, resolveProviderAssignment } from "@/lib/ai/routing";
import type { AiRouteRole } from "@/lib/ai/routing";
import {
    resolveEffectiveThinkingLevel,
    resolveThinkingCapability,
    THINKING_LEVELS,
    THINKING_TASK_GROUPS,
} from "@/lib/ai/thinking-level";
import type { ThinkingLevel, ThinkingStrategy, ThinkingTaskGroup } from "@/lib/ai/thinking-level";
import { isVendorProvider } from "@/lib/ai/vendor-presets";
import type { AiCallKind } from "@/lib/ai/usage";
import type { AiProviderId } from "@/lib/config/types";
import type { AppConfig } from "@/types/api";

interface ThinkingPolicySettingsProps {
    config: AppConfig;
    setConfig: Dispatch<SetStateAction<AppConfig>>;
}

const FOLLOW_DEFAULT = '__default__';
const TASK_LEVEL_OPTIONS = ['none', 'low', 'medium', 'high'] as const;

const GROUP_REPRESENTATIVE: Record<ThinkingTaskGroup, { kind: AiCallKind; role: AiRouteRole }> = {
    recognize: { kind: 'analyze', role: 'vision' },
    light: { kind: 'grade', role: 'text' },
    reasoning: { kind: 'practice', role: 'text' },
    visual: { kind: 'figure', role: 'vision' },
};

function getChannelThinkingLevel(config: AppConfig, provider: AiProviderId): ThinkingLevel | undefined {
    if (provider === 'openai') {
        const active = config.openai?.instances?.find((item) => item.id === config.openai?.activeInstanceId);
        return active?.thinkingLevel;
    }
    if (provider === 'azure') return config.azure?.thinkingLevel;
    if (provider === 'anthropic') return config.anthropic?.thinkingLevel;
    if (provider === 'gemini') return config.gemini?.thinkingLevel;
    if (provider === 'minimax-code') return config.minimaxCode?.thinkingLevel;
    if (provider === 'minimax-code-global') return config.minimaxCodeGlobal?.thinkingLevel;
    if (isVendorProvider(provider)) return config[provider]?.thinkingLevel;
    return undefined;
}

/** 按 AI 任务类型配置思考强度：提供一键预设（默认/省钱/均衡）与 4 组任务自定义覆盖 */
export function ThinkingPolicySettings({ config, setConfig }: ThinkingPolicySettingsProps) {
    const { t } = useLanguage();
    const policy = config.thinking;
    const strategy: ThinkingStrategy = policy?.strategy ?? 'channel';
    const taskLevels = policy?.taskLevels ?? {};
    const texts = t.settings?.ai?.thinkingPolicy;
    const levelLabels = t.settings?.ai?.thinkingLevels;

    const strategyOptions: SegmentedOption<ThinkingStrategy>[] = [
        { value: 'channel', label: texts?.strategies?.channel || "Default" },
        { value: 'economy', label: texts?.strategies?.economy || "Economy" },
        { value: 'balanced', label: texts?.strategies?.balanced || "Balanced" },
        { value: 'custom', label: texts?.strategies?.custom || "Custom" },
    ];

    const setStrategy = (next: ThinkingStrategy) => {
        setConfig((prev) => ({
            ...prev,
            thinking: {
                ...prev.thinking,
                strategy: next,
            },
        }));
    };

    const setGroupLevel = (group: ThinkingTaskGroup, value: string) => {
        setConfig((prev) => {
            const nextTaskLevels = { ...(prev.thinking?.taskLevels ?? {}) };
            if (value === FOLLOW_DEFAULT) {
                delete nextTaskLevels[group];
            } else {
                const parsed = THINKING_LEVELS.find((item) => item === value);
                if (parsed) nextTaskLevels[group] = parsed;
            }
            return {
                ...prev,
                thinking: {
                    strategy: 'custom',
                    ...(Object.keys(nextTaskLevels).length > 0 ? { taskLevels: nextTaskLevels } : {}),
                },
            };
        });
    };

    const clearCustomLevels = () => {
        setConfig((prev) => ({
            ...prev,
            thinking: { strategy: 'custom' },
        }));
    };

    const strategyHint = texts?.strategyHints?.[strategy] || "";
    const hasCustomOverrides = Object.keys(taskLevels).length > 0;

    return (
        <Card data-testid="thinking-policy-settings">
            <CardHeader className="pb-3">
                <CardTitle className="text-base">{texts?.title || "Thinking strategy by task"}</CardTitle>
                <CardDescription>
                    {texts?.desc || "Reasoning tokens also count toward output cost. Pick a preset or customize per task group; levels automatically adapt to each model's capability."}
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                <SegmentedControl options={strategyOptions} value={strategy} onChange={setStrategy} />

                {strategyHint && (
                    <p className="text-xs text-muted-foreground">{strategyHint}</p>
                )}

                {strategy === 'custom' && (
                    <div className="space-y-3 border-t pt-3">
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-muted-foreground">
                                {texts?.customHint || "Unset groups fall back to the channel's default thinking level."}
                            </span>
                            {hasCustomOverrides && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 px-2 text-xs text-muted-foreground"
                                    onClick={clearCustomLevels}
                                >
                                    {texts?.resetCustom || "Reset all"}
                                </Button>
                            )}
                        </div>

                        <div className="space-y-2.5">
                            {THINKING_TASK_GROUPS.map((group) => {
                                const { kind, role } = GROUP_REPRESENTATIVE[group];
                                const assignment = resolveProviderAssignment(config, role);
                                const targetModel = assignment.primaryModel || getProviderDefaultModel(config, assignment.primary) || '';
                                const channelLevel = getChannelThinkingLevel(config, assignment.primary);
                                const capability = resolveThinkingCapability(assignment.primary, targetModel);
                                const effective = resolveEffectiveThinkingLevel({
                                    provider: assignment.primary,
                                    model: targetModel,
                                    kind,
                                    channelLevel,
                                    policy: { strategy: 'custom', taskLevels },
                                });
                                const groupText = texts?.groups?.[group];
                                const currentValue = taskLevels[group] ?? FOLLOW_DEFAULT;

                                const badgeLabel = !capability.supported && currentValue !== FOLLOW_DEFAULT
                                    ? (texts?.effectiveUnsupported || "Not supported by model")
                                    : effective
                                        ? (texts?.effectiveLevel || "Effective: {level}").replace("{level}", levelLabels?.[effective] || effective)
                                        : (texts?.effectiveDefault || "Model default");

                                return (
                                    <div
                                        key={group}
                                        data-testid={`thinking-group-${group}`}
                                        className="flex flex-col gap-2 rounded-md border bg-background p-3 sm:flex-row sm:items-center sm:justify-between"
                                    >
                                        <div className="min-w-0 space-y-0.5">
                                            <Label htmlFor={`thinking-group-select-${group}`} className="text-sm font-medium">
                                                {groupText?.label || group}
                                            </Label>
                                            {groupText?.desc && (
                                                <p className="text-xs text-muted-foreground">{groupText.desc}</p>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                                            <Select value={currentValue} onValueChange={(next) => setGroupLevel(group, next)}>
                                                <SelectTrigger id={`thinking-group-select-${group}`} className="h-8 w-[148px] text-xs">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value={FOLLOW_DEFAULT}>
                                                        {texts?.followChannel || "Follow channel default"}
                                                    </SelectItem>
                                                    {TASK_LEVEL_OPTIONS.map((level) => (
                                                        <SelectItem key={level} value={level}>
                                                            {texts?.shortLevels?.[level] || levelLabels?.[level] || level}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                            <Badge
                                                variant={!capability.supported && currentValue !== FOLLOW_DEFAULT ? "outline" : "secondary"}
                                                className="max-w-[180px] truncate text-[11px] font-normal"
                                            >
                                                {badgeLabel}
                                            </Badge>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
