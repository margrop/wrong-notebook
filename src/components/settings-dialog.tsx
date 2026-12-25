"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { AlertTriangle, BarChart3, Bot, DatabaseBackup, Info, Languages, Loader2, MessageSquareText, Settings, Shield, User, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserManagement } from "@/components/admin/user-management";
import { AboutSettings } from "@/components/settings/about-settings";
import { AccountLogoutSetting } from "@/components/settings/account-logout-setting";
import { AccountSettings } from "@/components/settings/account-settings";
import { AiProviderSettings } from "@/components/settings/ai-provider-settings";
import { CnmTagImportSettings } from "@/components/settings/cnm-tag-import-settings";
import { DangerZoneSettings } from "@/components/settings/danger-zone-settings";
import { DeleteAccountSettings } from "@/components/settings/delete-account-settings";
import { AiConsentSetting } from "@/components/settings/ai-consent-setting";
import { DataBackupSettings } from "@/components/settings/data-backup-settings";
import { DebugLogSettings } from "@/components/settings/debug-log-settings";
import { ConfigProvenanceSettings } from "@/components/settings/config-provenance-settings";
import { GeneralSettings } from "@/components/settings/general-settings";
import { PaperGroupSettings } from "@/components/settings/paper-group-settings";
import { QuestionTypeSettings } from "@/components/settings/question-type-settings";
import { PromptSettings } from "@/components/settings/prompt-settings";
import { StudentSimpleSettings } from "@/components/settings/student-simple-settings";
import { TelemetrySettings } from "@/components/settings/telemetry/telemetry-settings";
import { TtsSettings } from "@/components/settings/tts-settings";
import { useLanguage } from "@/contexts/LanguageContext";
import { useQuestionNumbering } from "@/contexts/QuestionNumberingContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { useAccountCapabilities } from "@/lib/hooks/use-account-capabilities";
import { useStudentSimpleMode } from "@/lib/hooks/use-student-simple-mode";
import { apiClient } from "@/lib/api-client";
import { validateAiConfig } from "@/lib/ai-config-validation";
import { DEFAULT_TIME_ZONE } from "@/lib/date-time";
import { DEFAULT_QUESTION_NUMBERING, isQuestionNumbering } from "@/lib/seq-no/seq-no-format";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { trackEvent } from "@/lib/telemetry/client";
import type { SettingsSection } from "@/lib/telemetry/schema";
import type { AppConfig } from "@/types/api";

interface SettingsTabProps {
    value: string;
    icon: ReactNode;
    label: string;
}

function SettingsTab({ value, icon, label }: SettingsTabProps) {
    return (
        <TabsTrigger value={value} className="shrink-0 gap-1 px-2 text-xs lg:gap-2 lg:px-3 lg:text-sm">
            {icon}
            <span className="whitespace-nowrap">{label}</span>
        </TabsTrigger>
    );
}

export function SettingsDialog() {
    const { setTimeZone } = useTimeZone();
    const { setNumbering } = useQuestionNumbering();
    const { data: session } = useSession();
    const { capabilities } = useAccountCapabilities();
    const isAdmin = session?.user?.role === 'admin';
    const { isStudent, advancedToolsEnabled, isSimpleMode, setAdvancedToolsEnabled } = useStudentSimpleMode();
    const showAiSettings = isAdmin && !capabilities.hideAiSettings;
    const showSelfDelete = !capabilities.hideSelfDelete;
    const userId = session?.user?.id ?? '';
    const userEmail = session?.user?.email ?? '';
    const { t } = useLanguage();
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const dialogContentRef = useRef<HTMLDivElement>(null);
    const [saving, setSaving] = useState(false);
    const [loading, setLoading] = useState(false);
    const [config, setConfig] = useState<AppConfig>({ aiProvider: 'minimax' });
    const [savedConfig, setSavedConfig] = useState<AppConfig | null>(null);
    const [activeTab, setActiveTab] = useState<string>("general");

    const fetchSettings = useCallback(async () => {
        setLoading(true);
        try {
            const fetched = await apiClient.get<AppConfig>("/api/settings");
            setConfig(fetched);
            setSavedConfig(fetched);
        } catch (error) {
            frontendLogger.error('[SettingsDialog]', 'Failed to fetch settings', { error });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (open && !isSimpleMode) {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入页面或条件变化时加载，请求前后更新加载状态和结果
            fetchSettings();
        }
    }, [open, isSimpleMode, fetchSettings]);

    const handleSaveSettings = async (section: SettingsSection) => {
        const validationError = validateAiConfig(config, t);
        if (validationError) {
            toast.error(validationError);
            return;
        }

        setSaving(true);
        try {
            const updated = await apiClient.post<AppConfig>("/api/settings", config);
            setConfig(updated);
            setSavedConfig(updated);
            setTimeZone(updated.timeZone || DEFAULT_TIME_ZONE);
            setNumbering(isQuestionNumbering(updated.questionNumbering) ? updated.questionNumbering : DEFAULT_QUESTION_NUMBERING);
            toast.success(t.settings?.messages?.saved || "Settings saved");
            trackEvent("settings_changed", { section });
            // 保存成功后滚动到顶部，方便关闭对话框
            dialogContentRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (error) {
            frontendLogger.error('[SettingsDialog]', 'Failed to save settings', { error });
            toast.error(t.settings?.messages?.saveFailed || "Failed to save");
        } finally {
            setSaving(false);
        }
    };

    const saveButton = (label: string, section: SettingsSection) => (
        <Button onClick={() => handleSaveSettings(section)} disabled={saving} className="w-full">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {label}
        </Button>
    );

    const hasUnsavedChanges = isAdmin && !loading && savedConfig !== null && JSON.stringify(config) !== JSON.stringify(savedConfig);

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant="ghost" size="icon" className="rounded-full text-foreground">
                    <Settings className="h-5 w-5" />
                    <span className="sr-only">{t.settings?.title || "Settings"}</span>
                </Button>
            </DialogTrigger>
            <DialogContent
                ref={dialogContentRef}
                className={isSimpleMode
                    ? "w-[calc(100vw-2rem)] max-w-md max-h-[85vh] overflow-y-auto"
                    : "w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] lg:max-w-[900px] max-h-[85vh] overflow-y-auto"}
            >
                <DialogHeader>
                    <DialogTitle>{t.settings?.title || "Settings"}</DialogTitle>
                    <DialogDescription>
                        {t.settings?.desc || 'Manage your preferences and data.'}
                    </DialogDescription>
                </DialogHeader>

                {isSimpleMode ? (
                    <StudentSimpleSettings
                        advancedToolsEnabled={advancedToolsEnabled}
                        onAdvancedToolsChange={setAdvancedToolsEnabled}
                    />
                ) : (
                <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full min-w-0">
                    <TabsList className="sticky top-0 z-10 flex h-auto w-full max-w-full justify-start gap-1 overflow-x-auto bg-card py-1 sm:flex-wrap sm:overflow-visible lg:justify-center">
                        <SettingsTab value="general" icon={<Languages className="h-4 w-4" />} label={t.settings?.tabs?.general || "General"} />
                        <SettingsTab value="account" icon={<User className="h-4 w-4" />} label={t.settings?.tabs?.account || "Account"} />
                        <SettingsTab value="data" icon={<DatabaseBackup className="h-4 w-4" />} label={t.settings?.tabs?.data || "Data & Backup"} />
                        {showAiSettings && (
                            <SettingsTab value="ai" icon={<Bot className="h-4 w-4" />} label={t.settings?.tabs?.ai || "AI Provider"} />
                        )}
                        {isAdmin && (
                            <>
                                <SettingsTab value="prompts" icon={<MessageSquareText className="h-4 w-4" />} label={t.settings?.tabs?.prompts || "Prompts"} />
                                <SettingsTab value="admin" icon={<Shield className="h-4 w-4" />} label={t.settings?.tabs?.admin || "User Management"} />
                            </>
                        )}
                        <SettingsTab value="danger" icon={<AlertTriangle className="h-4 w-4" />} label={t.settings?.tabs?.danger || "Danger"} />
                        <SettingsTab value="about" icon={<Info className="h-4 w-4" />} label={t.settings?.tabs?.about || "About"} />
                    </TabsList>

                    <TabsContent value="general" className="space-y-4 py-4">
                        <GeneralSettings config={config} setConfig={setConfig} isAdmin={isAdmin} disabled={loading || saving} />
                        {isStudent && (
                            <div className="space-y-1.5 rounded-lg border bg-muted/30 p-4">
                                <div className="flex items-center justify-between gap-4">
                                    <Label htmlFor="student-advanced-tools-full">{t.settings.studentMode.advancedToolsLabel}</Label>
                                    <Switch
                                        id="student-advanced-tools-full"
                                        checked={advancedToolsEnabled}
                                        onCheckedChange={setAdvancedToolsEnabled}
                                    />
                                </div>
                                <p className="text-xs text-muted-foreground">{t.settings.studentMode.advancedToolsDesc}</p>
                            </div>
                        )}
                        <PaperGroupSettings />
                        <QuestionTypeSettings />
                        {isAdmin && !hasUnsavedChanges && saveButton(t.settings?.save || "Save Settings", "general")}
                    </TabsContent>

                    <TabsContent value="account" className="space-y-4 py-4">
                        <AccountSettings />
                        <AiConsentSetting />
                        <AccountLogoutSetting />
                    </TabsContent>

                    {showAiSettings && (
                        <TabsContent value="ai" className="space-y-4 py-4">
                            <AiProviderSettings config={config} setConfig={setConfig} loading={loading} saving={saving} onSave={() => handleSaveSettings("ai")} />
                            {!loading && <TtsSettings config={config} setConfig={setConfig} saving={saving} onSave={() => handleSaveSettings("tts")} />}
                        </TabsContent>
                    )}

                    <TabsContent value="prompts" className="space-y-4 py-4">
                        <PromptSettings
                            config={config}
                            onUpdate={(type, value) => setConfig(prev => ({ ...prev, prompts: { ...prev.prompts, [type]: value } }))}
                            onUpdateTeachingRule={(ruleId, language, value) => setConfig(prev => ({
                                ...prev,
                                prompts: {
                                    ...prev.prompts,
                                    teachingRules: {
                                        ...prev.prompts?.teachingRules,
                                        [ruleId]: {
                                            ...prev.prompts?.teachingRules?.[ruleId],
                                            [language]: value,
                                        },
                                    },
                                },
                            }))}
                        />
                        {saveButton(t.settings?.prompts?.save || "Save Prompt Settings", "prompts")}
                    </TabsContent>

                    {isAdmin && (
                        <TabsContent value="admin" className="space-y-4 py-4">
                            <Button
                                variant="outline"
                                className="w-full justify-start gap-2"
                                onClick={() => {
                                    setOpen(false);
                                    router.push("/admin");
                                }}
                            >
                                <BarChart3 className="h-4 w-4" />
                                {t.admin?.dashboard?.title || "Admin Dashboard"}
                            </Button>
                            <Button
                                variant="outline"
                                className="w-full justify-start gap-2"
                                onClick={() => {
                                    setOpen(false);
                                    router.push("/setup");
                                }}
                            >
                                <Wand2 className="h-4 w-4" />
                                {t.setup.rerun}
                            </Button>
                            <TelemetrySettings />
                            <DebugLogSettings />
                            <ConfigProvenanceSettings />
                            <CnmTagImportSettings />
                            <div className="border-t pt-4">
                                <UserManagement />
                            </div>
                        </TabsContent>
                    )}

                    <TabsContent value="data" className="space-y-4 py-4">
                        <DataBackupSettings isAdmin={isAdmin} userId={userId} userEmail={userEmail} />
                    </TabsContent>

                    <TabsContent value="danger" className="space-y-4 py-4">
                        <div className="space-y-3">
                            <DangerZoneSettings isAdmin={isAdmin} />
                            {showSelfDelete && <DeleteAccountSettings isAdmin={isAdmin} email={userEmail} />}
                        </div>
                    </TabsContent>

                    <TabsContent value="about" className="space-y-4 py-4">
                        <AboutSettings isAdmin={isAdmin} />
                    </TabsContent>
                    {hasUnsavedChanges && (
                        <div
                            data-testid="settings-unsaved-bar"
                            className="sticky bottom-0 z-20 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card/95 px-4 py-3 shadow-md backdrop-blur"
                        >
                            <span className="text-sm font-medium text-foreground">
                                {t.settings.general.unsavedChangesHint}
                            </span>
                            <div className="flex items-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={saving}
                                    onClick={() => setConfig(savedConfig)}
                                >
                                    {t.settings.general.resetChanges}
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={saving}
                                    onClick={() => handleSaveSettings(
                                        activeTab === "ai" ? "ai" : activeTab === "prompts" ? "prompts" : "general"
                                    )}
                                >
                                    {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                                    {t.settings?.save || "Save Settings"}
                                </Button>
                            </div>
                        </div>
                    )}
                </Tabs>
                )}
            </DialogContent>
        </Dialog>
    );
}
