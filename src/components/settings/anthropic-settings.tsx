"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { ModelSelector } from "@/components/ui/model-selector";
import { FieldLabel } from "@/components/settings/field-label";
import { useLanguage } from "@/contexts/LanguageContext";
import { getProviderDocs } from "@/lib/ai/provider-docs";
import type { ThinkingLevel } from "@/lib/ai/thinking-level";
import type { AppConfig } from "@/types/api";

type AnthropicConfig = NonNullable<AppConfig["anthropic"]>;

interface AnthropicSettingsProps {
    value?: AnthropicConfig;
    onChange: (value: AnthropicConfig) => void;
}

/** Anthropic 及兼容接口的配置表单 */
export function AnthropicSettings({ value, onChange }: AnthropicSettingsProps) {
    const { t } = useLanguage();
    const docs = getProviderDocs("anthropic");
    const update = (key: keyof AnthropicConfig, next: string) => onChange({ ...value, [key]: next });
    const updateThinkingLevel = (level: ThinkingLevel | undefined) => onChange({ ...value, thinkingLevel: level });
    const [showBaseUrl, setShowBaseUrl] = useState(() => Boolean(value?.baseUrl?.trim()));

    return (
        <div className="space-y-3 animate-in fade-in slide-in-from-top-2">
            <div className="space-y-2">
                <FieldLabel label="API Key" href={docs?.apiKey} linkText={t.settings.ai.docLinks.apiKey} />
                <PasswordInput
                    value={value?.apiKey || ""}
                    onChange={(e) => update("apiKey", e.target.value)}
                    placeholder="sk-ant-..."
                />
            </div>
            <div className="space-y-2">
                <button
                    type="button"
                    aria-expanded={showBaseUrl}
                    onClick={() => setShowBaseUrl((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                    {showBaseUrl ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    <span>{t.settings?.ai?.customBaseUrlToggle || "Custom Base URL (Optional)"}</span>
                </button>
                {showBaseUrl && (
                    <div className="space-y-2 pt-1">
                        <Label>Base URL (Optional)</Label>
                        <Input
                            value={value?.baseUrl || ""}
                            onChange={(e) => update("baseUrl", e.target.value)}
                            placeholder="https://api.anthropic.com"
                        />
                        <p className="text-xs text-muted-foreground">{t.settings?.ai?.anthropicBaseUrlHint}</p>
                    </div>
                )}
            </div>
            <ModelSelector
                provider="anthropic"
                apiKey={value?.apiKey}
                baseUrl={value?.baseUrl}
                currentModel={value?.model}
                onModelChange={(model) => update("model", model)}
                thinkingLevel={value?.thinkingLevel}
                onThinkingLevelChange={updateThinkingLevel}
                docsHref={docs?.models}
            />
        </div>
    );
}
