"use client";

import { useState } from "react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useLanguage } from "@/contexts/LanguageContext";
import { useNavigationPreferences } from "@/contexts/NavigationPreferencesContext";
import { getErrorMessage } from "@/lib/error-message";
import { frontendLogger } from "@/lib/frontend-logger";

/** 管理员本人视角的导航开关，切换后立即保存。 */
export function AdminOwnNotebookSetting() {
    const { t } = useLanguage();
    const { adminOwnNotebookEnabled, setAdminOwnNotebookEnabled } = useNavigationPreferences();
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<string>();

    const handleChange = async (enabled: boolean) => {
        setSaving(true);
        setMessage(undefined);
        try {
            await setAdminOwnNotebookEnabled(enabled);
            setMessage(t.importFlow.preferenceSaved);
        } catch (error) {
            setMessage(t.importFlow.preferenceSaveFailed);
            frontendLogger.error("[Settings]", "Failed to save admin notebook navigation preference", { error: getErrorMessage(error) });
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="space-y-2 border-t pt-4">
            <div className="flex items-center justify-between gap-4">
                <Label htmlFor="admin-own-notebook">{t.settings.general.adminOwnNotebookLabel}</Label>
                <Switch
                    id="admin-own-notebook"
                    checked={adminOwnNotebookEnabled !== false}
                    onCheckedChange={handleChange}
                    disabled={adminOwnNotebookEnabled === undefined || saving}
                />
            </div>
            <p className="text-xs text-muted-foreground">{t.settings.general.adminOwnNotebookDesc}</p>
            {message && <p className="text-xs text-muted-foreground" role="status">{message}</p>}
        </div>
    );
}
