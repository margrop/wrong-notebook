"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { signOut } from "next-auth/react";
import { Loader2, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient, ApiError } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";

interface DeleteAccountSettingsProps {
    isAdmin: boolean;
    /** 当前账号邮箱，用于展示二次确认要求 */
    email: string;
}

/** 注销账号：管理员输入密码后永久删除账号及数据；学生账号不能自助注销 */
export function DeleteAccountSettings({ isAdmin, email }: DeleteAccountSettingsProps) {
    const { t } = useLanguage();
    const text = t.settings.deleteAccount;
    const [open, setOpen] = useState(false);
    const [password, setPassword] = useState("");
    const [confirmEmail, setConfirmEmail] = useState("");
    const [deleting, setDeleting] = useState(false);

    const handleOpenChange = (next: boolean) => {
        if (deleting) return;
        setOpen(next);
        if (!next) {
            setPassword("");
            setConfirmEmail("");
        }
    };

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        if (!password || !confirmEmail) return;
        setDeleting(true);
        try {
            await apiClient.delete("/api/user", { body: JSON.stringify({ password, confirmEmail }) });
            toast.success(text.success);
            await signOut({ callbackUrl: "/login" });
        } catch (error) {
            const message = getApiErrorMessage(error);
            const wrongConfirm = message === "Account confirmation does not match";
            const wrongPassword = !wrongConfirm && error instanceof ApiError && error.status === 400;
            if (!wrongConfirm && !wrongPassword) {
                frontendLogger.error("[DeleteAccountSettings]", "delete account failed", { error });
            }
            toast.error(wrongConfirm ? text.wrongConfirm : wrongPassword ? text.wrongPassword : text.failed);
            setDeleting(false);
        }
    };

    return (
        <div className="p-4 border rounded-lg border-red-600/50 bg-red-100/50 dark:bg-red-900/40">
            <div className="flex items-center justify-between gap-3">
                <span className="text-sm flex items-center gap-2 text-red-900 dark:text-red-200 font-bold">
                    <UserX className="h-4 w-4" />
                    {text.title}
                </span>
                <Button
                    variant="destructive"
                    size="sm"
                    className="bg-red-700 hover:bg-red-800"
                    disabled={!isAdmin}
                    onClick={() => setOpen(true)}
                    aria-label={text.title}
                >
                    <UserX className="h-4 w-4" />
                </Button>
            </div>
            <p className="text-xs mt-2 text-red-800 dark:text-red-200 font-medium">
                {isAdmin ? text.desc : text.studentDisabled}
            </p>

            <Dialog open={open} onOpenChange={handleOpenChange}>
                <DialogContent className="sm:max-w-md">
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <DialogHeader>
                            <DialogTitle>{text.confirmTitle}</DialogTitle>
                            <DialogDescription>{text.confirmDesc}</DialogDescription>
                        </DialogHeader>
                        <div className="space-y-2">
                            <Label htmlFor="delete-account-confirm">{text.confirmEmailLabel}</Label>
                            <Input
                                id="delete-account-confirm"
                                autoComplete="email"
                                placeholder={email}
                                value={confirmEmail}
                                onChange={(event) => setConfirmEmail(event.target.value)}
                                disabled={deleting}
                            />
                            <p className="text-xs text-muted-foreground">{text.confirmEmailHint}</p>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="delete-account-password">{text.passwordLabel}</Label>
                            <PasswordInput
                                id="delete-account-password"
                                autoComplete="current-password"
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                disabled={deleting}
                            />
                        </div>
                        <DialogFooter className="gap-2">
                            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={deleting}>
                                {text.cancel}
                            </Button>
                            <Button type="submit" variant="destructive" disabled={!password || !confirmEmail || deleting}>
                                {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
                                {text.confirm}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
}
