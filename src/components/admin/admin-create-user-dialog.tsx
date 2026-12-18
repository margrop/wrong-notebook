"use client";

import { useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import { frontendLogger } from "@/lib/frontend-logger";
import { toast } from "@/lib/feedback";
import type { AdminUser } from "@/types/api";

type EducationStageOption = "unset" | "primary" | "junior_high" | "senior_high" | "university";

interface AdminCreateUserDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** 创建成功后回调，传入新创建的用户以便刷新列表或展示引导 */
    onCreated: (created: AdminUser) => void;
}

/** 管理员集中创建孩子/学生账户的对话框；账号固定为普通用户 */
export function AdminCreateUserDialog({ open, onOpenChange, onCreated }: AdminCreateUserDialogProps) {
    const { t } = useLanguage();
    const [email, setEmail] = useState("");
    const [name, setName] = useState("");
    const [password, setPassword] = useState("");
    const [educationStage, setEducationStage] = useState<EducationStageOption>("unset");
    const [enrollmentYear, setEnrollmentYear] = useState("");
    const [saving, setSaving] = useState(false);

    const reset = () => {
        setEmail("");
        setName("");
        setPassword("");
        setEducationStage("unset");
        setEnrollmentYear("");
    };

    const handleSubmit = async () => {
        if (saving) return;
        const trimmedEmail = email.trim();
        const trimmedName = name.trim();
        if (!trimmedEmail || !trimmedName || password.length < 6) {
            toast.warning(t.admin.createUserRequired || "Enter a name, email and a password of at least 6 characters.");
            return;
        }

        const parsedYear = enrollmentYear.trim() ? Number(enrollmentYear.trim()) : undefined;
        if (parsedYear !== undefined && (!Number.isInteger(parsedYear) || parsedYear < 2005 || parsedYear > 2040)) {
            toast.warning(t.admin.createUserInvalidYear || "Enter an integer between 2005 and 2040 for enrollment year.");
            return;
        }

        setSaving(true);
        try {
            const created = await apiClient.post<AdminUser>("/api/admin/users", {
                email: trimmedEmail,
                name: trimmedName,
                password,
                ...(educationStage !== "unset" ? { educationStage } : {}),
                ...(parsedYear !== undefined ? { enrollmentYear: parsedYear } : {}),
            });
            toast.success(t.admin.createUserSaved || "Account created");
            reset();
            onOpenChange(false);
            onCreated(created);
        } catch (error) {
            frontendLogger.error('[AdminCreateUser]', 'Failed to create child account', { error });
            toast.error(getApiErrorMessage(error) || t.admin.createUserFailed || "Could not create the account");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next); }}>
            <DialogContent className="max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{t.admin.createUser || "Create student account"}</DialogTitle>
                    <DialogDescription>{t.admin.createUserDesc || "Create a child or student account; it can be switched from the user list."}</DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="create-user-name">{t.admin.name || "Name"}</Label>
                        <Input id="create-user-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} placeholder={t.admin.namePlaceholder || "Student name"} />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="create-user-email">{t.admin.email || "Email"}</Label>
                        <Input id="create-user-email" type="email" inputMode="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} placeholder="student@example.com" />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="create-user-password">{t.admin.password || "Password"}</Label>
                        <PasswordInput id="create-user-password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={6} maxLength={128} placeholder={t.admin.passwordPlaceholder || "At least 6 characters"} />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="create-user-stage">{t.admin.createUserStage}</Label>
                            <Select value={educationStage} onValueChange={(value) => setEducationStage(value as EducationStageOption)}>
                                <SelectTrigger id="create-user-stage">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="unset">{t.admin.createUserStageUnset}</SelectItem>
                                    <SelectItem value="primary">{t.auth.primary}</SelectItem>
                                    <SelectItem value="junior_high">{t.auth.juniorHigh}</SelectItem>
                                    <SelectItem value="senior_high">{t.auth.seniorHigh}</SelectItem>
                                    <SelectItem value="university">{t.auth.university}</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="create-user-year">{t.admin.createUserEnrollmentYear}</Label>
                            <Input
                                id="create-user-year"
                                type="number"
                                value={enrollmentYear}
                                onChange={(event) => setEnrollmentYear(event.target.value)}
                                min={2005}
                                max={2040}
                                placeholder={t.admin.createUserEnrollmentYearPlaceholder}
                            />
                        </div>
                    </div>
                </div>
                <DialogFooter className="gap-2">
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>{t.common.cancel}</Button>
                    <Button onClick={handleSubmit} disabled={saving}>
                        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
                        {t.admin.createUserSubmit || "Create account"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
