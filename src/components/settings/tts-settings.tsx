"use client";

import { useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { ChevronDown, ChevronRight, Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FieldLabel } from "@/components/settings/field-label";
import { ProviderErrorDetail } from "@/components/settings/provider-error-detail";
import { useLanguage } from "@/contexts/LanguageContext";
import { getVendorName } from "@/lib/ai/vendor-presets";
import { apiClient } from "@/lib/api-client";
import { getSpeechAudio, unlockSpeechAudio } from "@/lib/cloud-speech";
import { getApiErrorDetails, getApiErrorMessage } from "@/lib/error-message";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { CLOUD_TTS_DEFAULTS, CLOUD_TTS_DOCS, CLOUD_TTS_FREE_TRIAL, TTS_MODES, defaultTtsEndpoint, getTtsChannelConfig, hasOwnTtsApiKey, isCloudTtsProvider } from "@/lib/tts/constants";
import type { CloudTtsSettings, TtsMode } from "@/lib/tts/constants";
import type { AppConfig } from "@/types/api";

interface TtsSettingsProps {
    config: AppConfig;
    setConfig: Dispatch<SetStateAction<AppConfig>>;
    saving: boolean;
    onSave: () => Promise<void>;
}

/**
 * 动画语音讲解的朗读方式（管理员）：浏览器本地语音，或由服务端调用 MiniMax、千问等渠道的语音合成。
 * 云端语音的 API Key 与「AI 设置」中对应渠道共用
 */
export function TtsSettings({ config, setConfig, saving, onSave }: TtsSettingsProps) {
    const { t, language } = useLanguage();
    const texts = t.settings.tts;
    const [expanded, setExpanded] = useState(false);
    const [previewing, setPreviewing] = useState(false);
    // 试听失败时服务商的原始报错，显示在按钮下方便于排查
    const [previewError, setPreviewError] = useState<string | null>(null);
    const mode: TtsMode = config.tts?.mode ?? "browser";
    const provider = isCloudTtsProvider(mode) ? mode : null;
    const settings = provider ? config.tts?.[provider] : undefined;

    const updateSettings = (key: keyof CloudTtsSettings, value: string) => {
        if (!provider) return;
        setConfig((prev) => ({ ...prev, tts: { ...prev.tts, [provider]: { ...prev.tts?.[provider], [key]: value } } }));
    };
    // 豆包语音的 Key 保存在语音设置中；其他语音与对应 AI 渠道共用 Key
    const ownApiKey = provider ? hasOwnTtsApiKey(provider) : false;
    const channel = provider ? getTtsChannelConfig(config, provider) : undefined;
    const apiKey = ownApiKey ? settings?.apiKey : channel?.apiKey;
    const updateApiKey = (value: string) => {
        if (!provider) return;
        if (ownApiKey) updateSettings("apiKey", value);
        else setConfig((prev) => ({ ...prev, [provider]: { ...prev[provider], apiKey: value } }));
    };

    // 试听前先保存，服务端按保存后的设置合成；在点击中先解锁播放（iOS Safari）
    const preview = async () => {
        unlockSpeechAudio();
        setPreviewing(true);
        setPreviewError(null);
        try {
            await onSave();
            const { id, version } = await apiClient.post<{ id: string; version: number }>("/api/tts", { text: texts.previewText, language }, { timeout: 120000, recoverable: true });
            const audio = getSpeechAudio();
            if (!audio) return;
            audio.src = `/api/tts/${id}?v=${version}`;
            audio.playbackRate = 1;
            await audio.play();
        } catch (error) {
            frontendLogger.error("[TtsSettings]", "Preview failed", { error });
            const code = getApiErrorMessage(error);
            toast.error(code === "TTS_NOT_CONFIGURED" ? texts.notConfigured : code === "TTS_PROVIDER_ERROR" ? texts.providerError : texts.previewFailed);
            setPreviewError(getApiErrorDetails(error) ?? null);
        } finally {
            setPreviewing(false);
        }
    };

    return (
        <div className="border rounded-lg bg-muted/30">
            <button
                type="button"
                data-testid="toggle-tts-settings"
                aria-expanded={expanded}
                onClick={() => setExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted/50"
            >
                <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-medium text-foreground">{texts.title}</div>
                    <div className="truncate text-xs text-muted-foreground">{texts.modes[mode]}</div>
                </div>
                {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
            </button>
            {expanded && (
            <div className="space-y-4 border-t px-4 pb-4 pt-3">
            <div className="space-y-2">
                <Label>{texts.title}</Label>
                <Select
                    value={mode}
                    onValueChange={(value: TtsMode) => setConfig((prev) => ({ ...prev, tts: { ...prev.tts, mode: value } }))}
                >
                    <SelectTrigger>
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        {TTS_MODES.map((value) => (
                            <SelectItem key={value} value={value}>{texts.modes[value]}</SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{provider ? texts.cloudHint : texts.browserHint}</p>
            </div>

            {provider && (
                <div key={provider} className="space-y-3 animate-in fade-in slide-in-from-top-2">
                    {CLOUD_TTS_FREE_TRIAL[provider] && (
                        <div className="rounded-md border border-green-200 bg-green-50 p-3 text-xs text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-300">
                            {texts.freeTrial}{" "}
                            <a href={CLOUD_TTS_FREE_TRIAL[provider]} target="_blank" rel="noopener noreferrer" className="underline">{texts.freeTrialLink}</a>
                        </div>
                    )}
                    <div className="space-y-2">
                        <FieldLabel label={provider === "openai" ? "OpenAI API Key" : ownApiKey ? texts.speechApiKey : `${getVendorName(provider, language)} API Key`} href={CLOUD_TTS_DOCS[provider].apiKey} linkText={t.settings.ai.docLinks.apiKey} />
                        <PasswordInput
                            value={apiKey || ""}
                            onChange={(e) => updateApiKey(e.target.value)}
                            placeholder={provider === "qwen" ? "sk-sp-..." : ownApiKey ? "" : "sk-..."}
                        />
                        <p className="text-xs text-muted-foreground">{texts.apiKeyHint[provider]}</p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-2">
                            <FieldLabel label={texts.model} href={CLOUD_TTS_DOCS[provider].model} linkText={texts.docs} />
                            <Input
                                value={settings?.model || ""}
                                onChange={(e) => updateSettings("model", e.target.value)}
                                placeholder={CLOUD_TTS_DEFAULTS[provider].model}
                            />
                        </div>
                        <div className="space-y-2">
                            <FieldLabel label={texts.voice} href={CLOUD_TTS_DOCS[provider].voice} linkText={texts.voiceList} />
                            <Input
                                value={settings?.voice || ""}
                                onChange={(e) => updateSettings("voice", e.target.value)}
                                placeholder={CLOUD_TTS_DEFAULTS[provider].voice}
                            />
                        </div>
                    </div>
                    <p className="text-xs text-muted-foreground">{texts.voiceHint[provider]}</p>
                    <div className="space-y-2">
                        <FieldLabel label={texts.endpoint} href={CLOUD_TTS_DOCS[provider].endpoint} linkText={texts.docs} />
                        <Input
                            value={settings?.endpoint || ""}
                            onChange={(e) => updateSettings("endpoint", e.target.value)}
                            placeholder={defaultTtsEndpoint(provider, channel)}
                        />
                        <p className="text-xs text-muted-foreground">{texts.endpointHint}</p>
                    </div>
                </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
                {provider && (
                    <Button variant="outline" onClick={preview} disabled={saving || previewing} className="sm:w-auto">
                        {previewing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
                        {texts.preview}
                    </Button>
                )}
                <Button onClick={() => void onSave()} disabled={saving || previewing} className="flex-1">
                    {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {texts.save}
                </Button>
            </div>
            {provider && previewError && (
                <div className="rounded-md border border-red-200 bg-red-50 p-2 dark:border-red-900 dark:bg-red-950/40">
                    <ProviderErrorDetail detail={previewError} />
                </div>
            )}
            </div>
            )}
        </div>
    );
}