"use client";

import { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { formatDateTime } from "@/lib/date-time";
import { Button } from "@/components/ui/button";
import { useAdminViewAs } from "@/contexts/AdminViewAsContext";
import type { ViewAsTarget } from "@/contexts/AdminViewAsContext";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Trash2, Ban, CheckCircle, Loader2, ArrowRightLeft, UserPlus, KeyRound } from "lucide-react";
import { AdminCreateUserDialog } from "@/components/admin/admin-create-user-dialog";
import { AdminResetPasswordDialog } from "@/components/admin/admin-reset-password-dialog";
import { AiConcurrencyLimitSetting } from "@/components/admin/ai-concurrency-limit-setting";
import { AiUsageToday } from "@/components/admin/ai-usage-today";
import { apiClient } from "@/lib/api-client";
import { AdminUser, AppConfig } from "@/types/api";
import { toast, confirmDialog } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { getApiErrorMessage } from "@/lib/error-message";

export function UserManagement() {
    const { timeZone } = useTimeZone();
    const { data: session } = useSession();
    const { t } = useLanguage();
    const { setViewingAs } = useAdminViewAs();
    const [users, setUsers] = useState<AdminUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [allowRegistration, setAllowRegistration] = useState(false);
    const [savingRegistration, setSavingRegistration] = useState(false);
    const [aiDailyLimit, setAiDailyLimit] = useState("0");
    const [savingLimit, setSavingLimit] = useState(false);
    const [createOpen, setCreateOpen] = useState(false);
    const [resetUser, setResetUser] = useState<AdminUser | null>(null);
    const [roleSavingId, setRoleSavingId] = useState<string | null>(null);

    const fetchUsers = useCallback(async () => {
        setLoading(true);
        try {
            const data = await apiClient.get<AdminUser[]>("/api/admin/users");
            setUsers(data);
        } catch (error) {
            frontendLogger.error('[UserManagement]', 'Failed to fetch users', { error });
        } finally {
            setLoading(false);
        }
    }, []);

    const fetchConfig = useCallback(async () => {
        try {
            const data = await apiClient.get<AppConfig>("/api/settings");
            setAllowRegistration(data.allowRegistration === true);
            setAiDailyLimit(String(data.aiDailyLimit ?? 0));
        } catch (error) {
            frontendLogger.error('[UserManagement]', 'Failed to fetch config', { error });
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入页面或条件变化时加载，请求前后更新加载状态和结果
        fetchUsers();
        fetchConfig();
    }, [fetchUsers, fetchConfig]);

    const handleToggleRegistration = async (checked: boolean) => {
        setSavingRegistration(true);
        try {
            await apiClient.post("/api/settings", { allowRegistration: checked });
            setAllowRegistration(checked);
        } catch (error) {
            frontendLogger.error('[UserManagement]', 'Failed to update registration setting', { error });
            toast.error(t.common.error);
        } finally {
            setSavingRegistration(false);
        }
    };

    const parsedLimit = Number(aiDailyLimit);
    const limitValid = aiDailyLimit.trim() !== "" && Number.isInteger(parsedLimit) && parsedLimit >= 0;

    const handleSaveLimit = async () => {
        if (!limitValid) return;
        setSavingLimit(true);
        try {
            await apiClient.post("/api/settings", { aiDailyLimit: parsedLimit });
            toast.success(t.admin.aiDailyLimitSaved);
        } catch (error) {
            frontendLogger.error('[UserManagement]', 'Failed to update AI daily limit', { error });
            toast.error(t.common.error);
        } finally {
            setSavingLimit(false);
        }
    };

    const handleChangeRole = async (user: AdminUser, role: "admin" | "user") => {
        if (role === user.role) return;
        setRoleSavingId(user.id);
        try {
            await apiClient.patch(`/api/admin/users/${user.id}`, { role });
            toast.success(t.admin.roleSaved || "Role updated");
            await fetchUsers();
        } catch (error) {
            frontendLogger.error('[UserManagement]', 'Failed to update user role', { error });
            toast.error(getApiErrorMessage(error) || t.admin.roleSaveFailed || "Could not update the role");
        } finally {
            setRoleSavingId(null);
        }
    };

    const handleToggleStatus = async (user: AdminUser) => {
        const confirmMsg = user.isActive
            ? t.admin.confirmDisable
            : t.admin.confirmEnable;

        if (!(await confirmDialog(confirmMsg))) return;

        try {
            await apiClient.patch(`/api/admin/users/${user.id}`, { isActive: !user.isActive });
            fetchUsers();
        } catch (error) {
            frontendLogger.error('[UserManagement]', 'Failed to update user status', { error });
            toast.error(t.common.error);
        }
    };

    const handleDelete = async (user: AdminUser) => {
        if (!(await confirmDialog(t.admin.confirmDelete, { destructive: true }))) return;

        try {
            await apiClient.delete(`/api/admin/users/${user.id}`);
            fetchUsers();
        } catch (error) {
            frontendLogger.error('[UserManagement]', 'Failed to delete user', { error });
            const text = getApiErrorMessage(error) || t.common.error;
            toast.error(text);
        }
    };

    // 以目标学生身份查看并切换到学习界面；管理接口仍按管理员会话鉴权
    const handleSwitchUser = async (user: AdminUser) => {
        try {
            const response = await apiClient.post<{ target?: ViewAsTarget }>("/api/admin/view-as", { userId: user.id });
            setViewingAs(response.target ?? { id: user.id, name: user.name ?? null, email: user.email });
            toast.success(t.admin.viewAs?.switched?.replace("{name}", user.name || user.email) || t.admin.viewAs?.enter);
            // 整页跳转以关闭设置对话框并刷新会话视角
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- 需要整页导航关闭跨路由残留的设置对话框
            window.location.assign("/notebooks");
        } catch (error) {
            frontendLogger.error('[UserManagement]', 'Failed to switch to child account', { error });
            toast.error(t.admin.viewAs?.enterFailed || t.common.error);
        }
    };

    if (loading) {
        return <div className="flex justify-center py-8"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>;
    }

    return (
        <div className="space-y-4">
            {/* 管理员集中创建孩子账户；创建后可在列表中切换查看 */}
            <div className="flex justify-end">
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                    <UserPlus className="mr-2 h-4 w-4" />
                    {t.admin.createUser || "Create student account"}
                </Button>
            </div>
            <AdminCreateUserDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={fetchUsers} />
            <AdminResetPasswordDialog
                open={resetUser !== null}
                onOpenChange={(next) => { if (!next) setResetUser(null); }}
                user={resetUser}
                onReset={fetchUsers}
            />

            {/* 注册开关 */}
            <div className="flex items-center justify-between p-4 border rounded-lg bg-muted/30">
                <div className="space-y-0.5">
                    <Label className="text-base">
                        {t.admin?.allowRegistration || "Allow New Registrations"}
                    </Label>
                    <p className="text-sm text-muted-foreground">
                        {t.admin?.allowRegistrationDesc || "When disabled, new users cannot register"}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    {savingRegistration && <Loader2 className="h-4 w-4 animate-spin" />}
                    <Switch
                        checked={allowRegistration}
                        onCheckedChange={handleToggleRegistration}
                        disabled={savingRegistration}
                    />
                </div>
            </div>

            {/* 每日 AI 次数 */}
            <div className="flex flex-col gap-3 p-4 border rounded-lg bg-muted/30 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                    <Label htmlFor="ai-daily-limit" className="text-base">{t.admin.aiDailyLimit}</Label>
                    <p className="text-sm text-muted-foreground">{t.admin.aiDailyLimitDesc}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <Input
                        id="ai-daily-limit"
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        value={aiDailyLimit}
                        onChange={(e) => setAiDailyLimit(e.target.value)}
                        aria-invalid={!limitValid}
                        className="w-24"
                    />
                    <Button size="sm" onClick={handleSaveLimit} disabled={savingLimit || !limitValid} data-testid="ai-daily-limit-save">
                        {savingLimit && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                        {t.common.save}
                    </Button>
                </div>
            </div>

            {/* 同一模型的 AI 并发上限 */}
            <AiConcurrencyLimitSetting />

            {/* 移动端卡片视图 */}
            <div className="sm:hidden space-y-3">
                {users.map((user) => (
                    <div key={user.id} className="border rounded-lg p-4 bg-card space-y-3">
                        <div className="flex justify-between items-start">
                            <div>
                                <div className="font-medium">{user.name || "N/A"}</div>
                                <div className="text-sm text-muted-foreground">{user.email}</div>
                            </div>
                            <Badge variant={user.role === "admin" ? "default" : "secondary"}>
                                {user.role === "admin" ? t.admin.admin : t.admin.user}
                            </Badge>
                        </div>
                        <div className="flex justify-between text-sm">
                            <div className="text-muted-foreground">
                                {t.admin.errors}: {user._count.errorItems} | {t.admin.practiceCount}: {user._count.practiceRecords} | <AiUsageToday user={user} />
                            </div>
                            <Badge variant={user.isActive ? "default" : "destructive"} className="text-xs">
                                {user.isActive ? t.admin.active : t.admin.disabled}
                            </Badge>
                        </div>
                        <div className="flex justify-between items-center pt-2 border-t">
                            <div className="text-xs text-muted-foreground">
                                {formatDateTime(user.createdAt, 'yyyy-MM-dd', timeZone)}
                            </div>
                            <div className="flex gap-2">
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleSwitchUser(user)}
                                    title={t.admin.viewAs?.switch || "Switch to this account"}
                                >
                                    <ArrowRightLeft className="h-4 w-4" />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleToggleStatus(user)}
                                    disabled={user.id === session?.user?.id}
                                >
                                    {user.isActive ? (
                                        <Ban className="h-4 w-4 text-orange-500" />
                                    ) : (
                                        <CheckCircle className="h-4 w-4 text-green-500" />
                                    )}
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setResetUser(user)}
                                    title={t.admin.resetPassword || "Reset password"}
                                >
                                    <KeyRound className="h-4 w-4 text-blue-500" />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleDelete(user)}
                                    disabled={user.id === session?.user?.id}
                                >
                                    <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                            </div>
                        </div>
                    </div>
                ))}
            </div>

            {/* 桌面端表格视图 */}
            <div className="hidden sm:block border rounded-lg overflow-hidden">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t.admin.nameEmail}</TableHead>
                            <TableHead>{t.admin.role}</TableHead>
                            <TableHead>{t.admin.stats}</TableHead>
                            <TableHead>{t.admin.createdAt}</TableHead>
                            <TableHead>{t.admin.status}</TableHead>
                            <TableHead className="text-right">{t.admin.actions}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {users.map((user) => (
                            <TableRow key={user.id}>
                                <TableCell>
                                    <div className="font-medium">{user.name || "N/A"}</div>
                                    <div className="text-sm text-muted-foreground">{user.email}</div>
                                </TableCell>
                                <TableCell>
                                    <div className="flex items-center gap-1">
                                        <Select
                                            value={user.role === "admin" ? "admin" : "user"}
                                            onValueChange={(value) => { void handleChangeRole(user, value as "admin" | "user"); }}
                                            disabled={roleSavingId === user.id || user.id === session?.user?.id || user.email === 'admin@localhost'}
                                        >
                                            <SelectTrigger className="h-8 w-28" data-testid="admin-role-select" title={t.admin.role || "Role"}>
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="admin">{t.admin.admin}</SelectItem>
                                                <SelectItem value="user">{t.admin.user}</SelectItem>
                                            </SelectContent>
                                        </Select>
                                        {roleSavingId === user.id && <Loader2 className="h-4 w-4 animate-spin" />}
                                    </div>
                                </TableCell>
                                <TableCell>
                                    <div className="text-sm">
                                        {t.admin.errors}: {user._count.errorItems}
                                    </div>
                                    <div className="text-sm">
                                        {t.admin.practiceCount}: {user._count.practiceRecords}
                                    </div>
                                    <div className="text-sm">
                                        <AiUsageToday user={user} />
                                    </div>
                                </TableCell>
                                <TableCell>
                                    {formatDateTime(user.createdAt, 'yyyy-MM-dd', timeZone)}
                                </TableCell>
                                <TableCell>
                                    <Badge variant={user.isActive ? "default" : "destructive"}>
                                        {user.isActive ? t.admin.active : t.admin.disabled}
                                    </Badge>
                                </TableCell>
                                <TableCell className="text-right space-x-2">
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleSwitchUser(user)}
                                        title={t.admin.viewAs?.switch || "Switch to this account"}
                                    >
                                        <ArrowRightLeft className="h-4 w-4" />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleToggleStatus(user)}
                                        disabled={user.id === session?.user?.id}
                                        title={user.isActive ? t.admin.disable : t.admin.enable}
                                    >
                                        {user.isActive ? (
                                            <Ban className="h-4 w-4 text-orange-500" />
                                        ) : (
                                            <CheckCircle className="h-4 w-4 text-green-500" />
                                        )}
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => setResetUser(user)}
                                        title={t.admin.resetPassword || "Reset password"}
                                        data-testid="admin-reset-password"
                                    >
                                        <KeyRound className="h-4 w-4 text-blue-500" />
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleDelete(user)}
                                        disabled={user.id === session?.user?.id}
                                        title={t.admin.delete}
                                    >
                                        <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>
        </div>
    );
}
