"use client";

import { useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import { frontendLogger } from "@/lib/frontend-logger";
import { toast } from "@/lib/feedback";
import type { AdminUser } from "@/types/api";

interface AdminResetPasswordDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** 被重置密码的用户；关闭时为 null */
    user: AdminUser | null;
    /** 重置成功后刷新用户列表 */
    onReset: () => void;
}

/** 管理员为指定用户重置密码的对话框 */
export function AdminResetPasswordDialog({ open, onOpenChange, user, onReset }: AdminResetPasswordDialogProps) {
    const { t } = useLanguage();
    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [saving, setSaving] = useState(false);

    const resetFields = () => {
        setPassword("");
        setConfirm("");
    };

    const handleOpenChange = (next: boolean) => {
        if (saving) return;
        if (!next) resetFields();
        onOpenChange(next);
    };

    const handleSubmit = async () => {
        if (saving || !user) return;
        if (password.length < 6) {
            toast.warning(t.admin.passwordTooShort || "Password must be at least 6 characters.");
            return;
        }
        if (password !== confirm) {
            toast.warning(t.admin.passwordMismatch || "The two passwords do not match.");
            return;
        }

        setSaving(true);
        try {
            await apiClient.patch<AdminUser>(`/api/admin/users/${user.id}`, { password });
            toast.success(t.admin.resetPasswordSaved || "Password reset");
            resetFields();
            onOpenChange(false);
            onReset();
        } catch (error) {
            frontendLogger.error('[AdminResetPassword]', 'Failed to reset password', { error });
            toast.error(getApiErrorMessage(error) || t.admin.resetPasswordFailed || "Could not reset the password");
        } finally {
            setSaving(false);
        }
    };

    const displayName = user?.name || user?.email || "";

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent className="max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{t.admin.resetPasswordTitle || "Reset password"}</DialogTitle>
                    <DialogDescription>
                        {(t.admin.resetPasswordDesc || "Set a new password for {name}. It takes effect immediately.").replace("{name}", displayName)}
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="reset-password-new">{t.admin.newPassword || "New password"}</Label>
                        <Input id="reset-password-new" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} maxLength={128} placeholder={t.admin.passwordPlaceholder || "At least 6 characters"} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="reset-password-confirm">{t.admin.confirmPassword || "Confirm password"}</Label>
                        <Input id="reset-password-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} minLength={6} maxLength={128} placeholder={t.admin.passwordPlaceholder || "At least 6 characters"} />
                    </div>
                </div>
                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={saving}>{t.common.cancel}</Button>
                    <Button onClick={handleSubmit} disabled={saving}>
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <KeyRound className="mr-2 h-4 w-4" />}
                        {t.admin.resetPasswordSubmit || "Reset password"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
