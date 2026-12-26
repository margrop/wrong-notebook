"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProviderConfigForm } from "@/components/settings/provider-config-form";
import { apiClient } from "@/lib/api-client";
import {
    AI_PROVIDER_IDS,
    aiProviderName,
    getProviderDefaultModel,
    getProviderModelFetchInfo,
    isProviderConfigured,
    resolveProviderAssignment,
} from "@/lib/ai/routing";
import type { AiRouteRole, ProviderAssignment } from "@/lib/ai/routing";
import type { AiProviderId } from "@/lib/config/types";
import type { AIModel, AppConfig, ModelsResponse } from "@/types/api";

interface ChannelRoutingSettingsProps {
    config: AppConfig;
    setConfig: Dispatch<SetStateAction<AppConfig>>;
}

/** 空字符串表示跟随默认渠道或默认模型 */
const FOLLOW_DEFAULT = '__default__';
const CUSTOM_MODEL = '__custom__';

type RoutingKey = AiRouteRole | 'fallback';
type RoutingModelKey = 'visionModel' | 'textModel' | 'fallbackModel';

const MODEL_KEY_FOR: Record<RoutingKey, RoutingModelKey> = {
    vision: 'visionModel',
    text: 'textModel',
    fallback: 'fallbackModel',
};

/** 渠道分工：识别与文本分析分别选择提供商和模型，以及额度用完后自动切换的备用渠道 */
export function ChannelRoutingSettings({ config, setConfig }: ChannelRoutingSettingsProps) {
    const { t, language } = useLanguage();
    const texts = t.settings?.ai?.routing;
    const defaultLabel = `${texts?.followDefault || "Follow the default channel"} (${aiProviderName(config.aiProvider, language)})`;

    const updateProvider = (key: RoutingKey, value: string) => {
        const nextProvider = value === FOLLOW_DEFAULT ? '' : value as AiProviderId;
        const modelKey = MODEL_KEY_FOR[key];
        setConfig((prev) => {
            const changed = (prev.routing?.[key] || '') !== nextProvider;
            return {
                ...prev,
                routing: {
                    ...prev.routing,
                    [key]: nextProvider,
                    // 切换提供商时清空旧模型覆盖，避免把原渠道的模型名发给新渠道
                    ...(changed ? { [modelKey]: '' } : {}),
                },
            };
        });
    };

    const updateModel = (key: RoutingModelKey, value: string) => {
        setConfig((prev) => ({
            ...prev,
            routing: { ...prev.routing, [key]: value },
        }));
    };

    /** 选择某个渠道后直接展开它的配置，省去在主渠道下拉里来回切换 */
    const configure = (provider: AiProviderId) => setConfig((prev) => ({ ...prev, aiProvider: provider }));

    const openaiHint = t.settings?.ai?.routingFallbackHint || "Used automatically when the main channel reports exhausted quota, an expired login, missing permission or lacks image support. Leave empty to disable.";
    const visionProvider: AiProviderId = config.routing?.vision || config.aiProvider;
    const textProvider: AiProviderId = config.routing?.text || config.aiProvider;
    const fallbackProvider = config.routing?.fallback || '';

    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-base">{texts?.title || "Channel routing"}</CardTitle>
                <CardDescription>{texts?.desc || "Images need a vision model while text analysis can use a cheaper one. Route them to different providers and models to save cost; results are recorded per channel."}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="space-y-3">
                    <div className="space-y-2">
                        <Label>{texts?.vision || "Image recognition"}</Label>
                        <Select value={config.routing?.vision || FOLLOW_DEFAULT} onValueChange={(value) => updateProvider('vision', value)}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={FOLLOW_DEFAULT}>{defaultLabel}</SelectItem>
                                {AI_PROVIDER_IDS.map((id) => (
                                    <SelectItem key={id} value={id}>{aiProviderName(id, language)}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <RoutingModelField
                        id="routing-vision-model"
                        label={texts?.visionModel || "Image recognition model (optional)"}
                        provider={visionProvider}
                        config={config}
                        value={config.routing?.visionModel || ''}
                        onChange={(value) => updateModel('visionModel', value)}
                    />
                    <p className="text-xs text-muted-foreground">{texts?.visionHint || "Question photos, figure redrawing and image splitting. The model must support images."}</p>
                </div>

                <div className="space-y-3 border-t pt-4">
                    <div className="space-y-2">
                        <Label>{texts?.text || "Text analysis"}</Label>
                        <Select value={config.routing?.text || FOLLOW_DEFAULT} onValueChange={(value) => updateProvider('text', value)}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={FOLLOW_DEFAULT}>{defaultLabel}</SelectItem>
                                {AI_PROVIDER_IDS.map((id) => (
                                    <SelectItem key={id} value={id}>{aiProviderName(id, language)}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <RoutingModelField
                        id="routing-text-model"
                        label={texts?.textModel || "Text analysis model (optional)"}
                        provider={textProvider}
                        config={config}
                        value={config.routing?.textModel || ''}
                        onChange={(value) => updateModel('textModel', value)}
                    />
                    <p className="text-xs text-muted-foreground">{texts?.textHint || "Solving, similar questions, grading and knowledge points. A cheaper text model is usually enough."}</p>
                </div>

                <div className="space-y-3 border-t pt-4">
                    <div className="space-y-2">
                        <Label>{texts?.fallback || "Fallback channel"}</Label>
                        <Select value={config.routing?.fallback || FOLLOW_DEFAULT} onValueChange={(value) => updateProvider('fallback', value)}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={FOLLOW_DEFAULT}>{texts?.noFallback || "Not used"}</SelectItem>
                                {AI_PROVIDER_IDS.map((id) => (
                                    <SelectItem key={id} value={id}>{aiProviderName(id, language)}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    {fallbackProvider && (
                        <RoutingModelField
                            id="routing-fallback-model"
                            label={texts?.fallbackModel || "Fallback model (optional)"}
                            provider={fallbackProvider}
                            config={config}
                            value={config.routing?.fallbackModel || ''}
                            onChange={(value) => updateModel('fallbackModel', value)}
                        />
                    )}
                    <p className="text-xs text-muted-foreground">{openaiHint}</p>
                </div>

                <RoutingPreview config={config} setConfig={setConfig} configure={configure} />
            </CardContent>
        </Card>
    );
}

interface RoutingModelFieldProps {
    id: string;
    label: string;
    provider: AiProviderId;
    config: AppConfig;
    value: string;
    onChange: (value: string) => void;
}

/** 渠道分工的模型覆盖输入：留空跟随渠道默认模型；支持拉取渠道模型列表进行下拉选择或手动填写 */
function RoutingModelField({ id, label, provider, config, value, onChange }: RoutingModelFieldProps) {
    const { t } = useLanguage();
    const texts = t.settings?.ai?.routing;
    const [models, setModels] = useState<AIModel[]>([]);
    const [fetchedForProvider, setFetchedForProvider] = useState<AiProviderId | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [useCustom, setUseCustom] = useState(false);

    const activeModels = fetchedForProvider === provider ? models : [];
    const defaultModel = getProviderDefaultModel(config, provider);
    const fetchInfo = getProviderModelFetchInfo(config, provider);
    const canFetch = Boolean(fetchInfo?.apiKey);
    const followModelText = defaultModel
        ? `${texts?.followChannelModel || "Follow channel default model"} (${defaultModel})`
        : (texts?.followChannelModel || "Follow channel default model");

    const fetchModels = async () => {
        if (!fetchInfo?.apiKey) return;
        setLoading(true);
        setError(null);
        try {
            const data = await apiClient.post<ModelsResponse>("/api/ai/models", {
                provider,
                apiKey: fetchInfo.apiKey,
                ...(fetchInfo.baseUrl ? { baseUrl: fetchInfo.baseUrl } : {}),
            });
            if ('error' in data && typeof data.error === 'string') {
                setError(data.error);
                setModels([]);
                setFetchedForProvider(provider);
                setUseCustom(true);
                return;
            }
            setModels(data.models);
            setFetchedForProvider(provider);
            setUseCustom(false);
        } catch (err) {
            const msg = (err instanceof Error && err.message) || (t.modelSelector?.fetchFailed || "Failed to fetch models");
            setError(msg);
            setModels([]);
            setFetchedForProvider(provider);
            setUseCustom(true);
        } finally {
            setLoading(false);
        }
    };

    const showSelect = !useCustom && activeModels.length > 0;
    const selectValue = !value
        ? FOLLOW_DEFAULT
        : activeModels.some((item) => item.id === value)
            ? value
            : CUSTOM_MODEL;

    return (
        <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
                <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
                {fetchInfo !== null && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs text-muted-foreground"
                        onClick={fetchModels}
                        disabled={loading || !canFetch}
                        title={texts?.fetchModels || "Fetch model list"}
                    >
                        {loading ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <RefreshCw className="mr-1 h-3 w-3" />}
                        {texts?.fetchModels || "Fetch model list"}
                    </Button>
                )}
            </div>
            {error && <p className="text-xs text-amber-600 dark:text-amber-400">{error}</p>}
            {showSelect ? (
                <Select
                    value={selectValue}
                    onValueChange={(next) => {
                        if (next === FOLLOW_DEFAULT) {
                            onChange('');
                        } else if (next === CUSTOM_MODEL) {
                            setUseCustom(true);
                        } else {
                            onChange(next);
                        }
                    }}
                >
                    <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value={FOLLOW_DEFAULT}>{followModelText}</SelectItem>
                        {activeModels.map((item) => (
                            <SelectItem key={item.id} value={item.id}>{item.name || item.id}</SelectItem>
                        ))}
                        <SelectItem value={CUSTOM_MODEL}>{texts?.customModelOption || "Custom model..."}</SelectItem>
                    </SelectContent>
                </Select>
            ) : (
                <Input
                    id={id}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    placeholder={followModelText}
                />
            )}
        </div>
    );
}

interface RoutingPreviewProps {
    config: AppConfig;
    setConfig: Dispatch<SetStateAction<AppConfig>>;
    configure: (provider: AiProviderId) => void;
}

/** 显示分工后实际使用的渠道与模型；某个渠道还没配置时就在下面直接填写 */
function RoutingPreview({ config, setConfig, configure }: RoutingPreviewProps) {
    const { t, language } = useLanguage();
    const texts = t.settings?.ai?.routing;
    const [editingProvider, setEditingProvider] = useState<AiProviderId | null>(null);
    const vision = resolveProviderAssignment(config, 'vision');
    const text = resolveProviderAssignment(config, 'text');
    const providers = Array.from(new Set([vision.primary, vision.fallback, text.primary, text.fallback].filter((id): id is AiProviderId => Boolean(id))));
    const unconfigured = providers.filter((id) => !isProviderConfigured(config, id));
    // 主渠道的配置表单已经显示在「渠道分工」上方，这里不再重复渲染，避免同一渠道出现两份输入框
    const inlineForms = unconfigured.filter((id) => id !== config.aiProvider);
    // 已配置但非主渠道的分工/备用渠道，允许原地按需展开编辑，避免误切主渠道
    const editableConfigured = providers.filter((id) => id !== config.aiProvider && isProviderConfigured(config, id));
    const activeEditing = editingProvider && editableConfigured.includes(editingProvider) ? editingProvider : null;

    const formatTarget = (provider: AiProviderId, model?: string) =>
        model ? `${aiProviderName(provider, language)} (${model})` : aiProviderName(provider, language);

    const summary = (assignment: ProviderAssignment) =>
        assignment.fallback
            ? `${formatTarget(assignment.primary, assignment.primaryModel)} → ${formatTarget(assignment.fallback, assignment.fallbackModel)}`
            : formatTarget(assignment.primary, assignment.primaryModel);

    return (
        <div className="space-y-3 rounded-md border bg-background p-3 text-sm">
            <div className="flex flex-col gap-1 sm:flex-row sm:justify-between">
                <span className="text-muted-foreground">{texts?.currentVision || "Recognition uses"}</span>
                <span className="font-medium break-all">{summary(vision)}</span>
            </div>
            <div className="flex flex-col gap-1 sm:flex-row sm:justify-between">
                <span className="text-muted-foreground">{texts?.currentText || "Text analysis uses"}</span>
                <span className="font-medium break-all">{summary(text)}</span>
            </div>
            {editableConfigured.length > 0 && (
                <div className="space-y-2 border-t pt-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                        {editableConfigured.map((id) => {
                            const isOpen = activeEditing === id;
                            return (
                                <Button
                                    key={id}
                                    type="button"
                                    variant={isOpen ? "secondary" : "outline"}
                                    size="sm"
                                    className="h-7 px-2.5 text-xs"
                                    onClick={() => setEditingProvider(isOpen ? null : id)}
                                >
                                    {isOpen
                                        ? (texts?.doneEditing || "Done")
                                        : (texts?.editChannel || "Edit {name}").replace('{name}', aiProviderName(id, language))}
                                </Button>
                            );
                        })}
                    </div>
                    {activeEditing && (
                        <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium">{aiProviderName(activeEditing, language)}</span>
                                <button type="button" className="text-xs underline text-muted-foreground" onClick={() => configure(activeEditing)}>
                                    {texts?.useAsDefault || "Use as main channel"}
                                </button>
                            </div>
                            <ProviderConfigForm provider={activeEditing} config={config} setConfig={setConfig} />
                        </div>
                    )}
                </div>
            )}
            {unconfigured.length > 0 && (
                <div className="space-y-3 border-t pt-3">
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                        {(texts?.configureMissing || "These channels are used but not configured yet: {names}").replace(
                            '{names}',
                            unconfigured.map((id) => aiProviderName(id, language)).join(texts?.listSeparator || ", "),
                        )}
                    </p>
                    {unconfigured.includes(config.aiProvider) && (
                        <p className="text-xs text-muted-foreground">
                            {texts?.fillCurrentAbove || "Fill in the channel settings above."}
                        </p>
                    )}
                    {inlineForms.map((id) => (
                        <div key={id} className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-medium">{aiProviderName(id, language)}</span>
                                <button type="button" className="text-xs underline text-muted-foreground" onClick={() => configure(id)}>
                                    {texts?.useAsDefault || "Use as main channel"}
                                </button>
                            </div>
                            <ProviderConfigForm provider={id} config={config} setConfig={setConfig} />
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}