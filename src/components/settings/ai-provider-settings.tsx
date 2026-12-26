"use client";

import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { ChevronDown, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { AiConnectionTest } from "@/components/settings/ai-connection-test";
import { ChannelRoutingSettings } from "@/components/settings/channel-routing-settings";
import { ProviderConfigForm } from "@/components/settings/provider-config-form";
import { ProviderDocLinks } from "@/components/settings/provider-doc-links";
import { ThinkingPolicySettings } from "@/components/settings/thinking-policy-settings";
import { useLanguage } from "@/contexts/LanguageContext";
import {
    AI_PROVIDER_GROUPS,
    AI_PROVIDER_IDS,
    aiProviderName,
    isProviderConfigured,
    resolveProviderAssignment,
} from "@/lib/ai/routing";
import type { AiProviderId } from "@/lib/config/types";
import type { AppConfig } from "@/types/api";

interface AiProviderSettingsProps {
    config: AppConfig;
    setConfig: Dispatch<SetStateAction<AppConfig>>;
    loading: boolean;
    saving: boolean;
    onSave: () => void;
    /** 默认折叠「渠道分工」进阶设置；未传时默认折叠并展示当前生效摘要 */
    defaultCollapseRouting?: boolean;
    /** 隐藏按任务调节思考强度（首次安装向导保持极简） */
    hideThinkingPolicy?: boolean;
}

/** AI 渠道设置：分组选择渠道、填写对应配置、按任务调节思考策略、折叠式渠道分工与连接测试 */
export function AiProviderSettings({
    config,
    setConfig,
    loading,
    saving,
    onSave,
    defaultCollapseRouting = true,
    hideThinkingPolicy = false,
}: AiProviderSettingsProps) {
    const [routingExpanded, setRoutingExpanded] = useState(!defaultCollapseRouting);
    const { t, language } = useLanguage();

    if (loading) {
        return (
            <div className="flex justify-center py-4">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
        );
    }

    const configured = AI_PROVIDER_IDS.filter((id) => isProviderConfigured(config, id));
    const configuredSet = new Set(configured);

    const vision = resolveProviderAssignment(config, 'vision');
    const text = resolveProviderAssignment(config, 'text');
    const hasCustomRouting =
        vision.primary !== config.aiProvider
        || Boolean(vision.primaryModel)
        || text.primary !== config.aiProvider
        || Boolean(text.primaryModel)
        || Boolean(vision.fallback)
        || Boolean(text.fallback);

    const routingSummary = hasCustomRouting
        ? [
            `${t.settings?.ai?.routing?.vision || "Vision"}: ${aiProviderName(vision.primary, language)}`,
            `${t.settings?.ai?.routing?.text || "Text"}: ${aiProviderName(text.primary, language)}`,
            ...(vision.fallback ? [`${t.settings?.ai?.routing?.fallback || "Fallback"}: ${aiProviderName(vision.fallback, language)}`] : []),
        ].join(" · ")
        : (t.settings?.ai?.routing?.summaryDefault || "All tasks use the main channel");

    const groupLabels = t.settings?.ai?.providerGroups;

    return (
        <div className="space-y-4 border rounded-lg p-4 bg-muted/30">
            <div className="space-y-2">
                <Label>{t.settings?.tabs?.ai || "AI Provider"}</Label>
                <Select
                    value={config.aiProvider}
                    onValueChange={(val: AiProviderId) => setConfig(prev => ({ ...prev, aiProvider: val }))}
                >
                    <SelectTrigger>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {AI_PROVIDER_GROUPS.map((group) => (
                            <SelectGroup key={group.id}>
                                <SelectLabel className="text-xs text-muted-foreground">
                                    {groupLabels?.[group.id] || group.id}
                                </SelectLabel>
                                {group.providers.map((id) => (
                                    <SelectItem key={id} value={id}>
                                        <span className="inline-flex items-center gap-2">
                                            <span>{aiProviderName(id, language)}</span>
                                            {configuredSet.has(id) && (
                                                <span
                                                    className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500"
                                                    aria-label={t.settings?.ai?.configuredTag || "Configured"}
                                                />
                                            )}
                                        </span>
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        ))}
                    </SelectContent>
                </Select>
                <ProviderDocLinks provider={config.aiProvider} />
                {configured.length > 1 && (
                    <p className="text-xs text-muted-foreground">
                        {(t.settings?.ai?.configuredChannels || "Already configured: {names}. Keep several channels so one can back up another.").replace(
                            "{names}",
                            configured.map((id) => aiProviderName(id, language)).join(t.settings?.ai?.routing?.listSeparator || ", "),
                        )}
                    </p>
                )}
            </div>

            <ProviderConfigForm provider={config.aiProvider} config={config} setConfig={setConfig} />

            {!hideThinkingPolicy && <ThinkingPolicySettings config={config} setConfig={setConfig} />}

            <div className="space-y-3">
                <button
                    type="button"
                    data-testid="toggle-channel-routing"
                    aria-expanded={routingExpanded}
                    onClick={() => setRoutingExpanded((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-2 rounded-md border bg-background/80 px-3 py-2.5 text-left hover:bg-muted/50"
                >
                    <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-medium text-foreground">
                            {t.settings?.ai?.routing?.advancedToggle || "Advanced: channel routing (optional)"}
                        </div>
                        <div
                            data-testid="channel-routing-summary"
                            className="truncate text-xs text-muted-foreground"
                        >
                            {routingSummary}
                        </div>
                    </div>
                    {routingExpanded ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
                </button>
                {routingExpanded && <ChannelRoutingSettings config={config} setConfig={setConfig} />}
            </div>

            <AiConnectionTest
                config={config}
                saving={saving}
                saveButton={
                    <Button onClick={onSave} disabled={saving} className="flex-1">
                        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {t.settings?.ai?.save || "Save AI Settings"}
                    </Button>
                }
            />
        </div>
    );
}