"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowRight, Check, CheckCircle2, Copy, LibraryBig, Loader2, Shield, SlidersHorizontal, UserPlus, Users, X } from "lucide-react";
import { AdminCreateUserDialog } from "@/components/admin/admin-create-user-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminViewAs } from "@/contexts/AdminViewAsContext";
import type { ViewAsTarget } from "@/contexts/AdminViewAsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { useNavigationPreferences } from "@/contexts/NavigationPreferencesContext";
import { navigateAfterViewAsChange } from "@/lib/admin-view-as";
import { apiClient } from "@/lib/api-client";
import { getErrorMessage } from "@/lib/error-message";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import type { AdminUser } from "@/types/api";

const subscribeNothing = () => () => {};
const MAX_QUICK_SWITCH_STUDENTS = 6;

/** 管理员关闭「启用本人错题录入与管理」时展示的精简首页 */
export function AdminHomeView() {
    const { t, language } = useLanguage();
    const { data: session } = useSession();
    const { switchViewingAs, viewingAs } = useAdminViewAs();
    const { setAdminOwnNotebookEnabled } = useNavigationPreferences();
    const [enabling, setEnabling] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string>();
    const [students, setStudents] = useState<ViewAsTarget[] | null>(null);
    const [createOpen, setCreateOpen] = useState(false);
    const [newlyCreated, setNewlyCreated] = useState<ViewAsTarget | null>(null);
    const [copiedAccount, setCopiedAccount] = useState(false);
    const [copyFallback, setCopyFallback] = useState<string | null>(null);
    const [switchingId, setSwitchingId] = useState<string | null>(null);
    // 问候语依赖本地时间，服务端渲染时返回 null，避免两端渲染不一致
    const hour = useSyncExternalStore(subscribeNothing, () => new Date().getHours(), () => null);

    const greeting = hour === null
        ? t.common.welcome.replace(/[，,\s]+$/, "")
        : hour < 12 ? t.home.greetingMorning
            : hour < 18 ? t.home.greetingAfternoon
                : t.home.greetingEvening;
    const name = viewingAs?.name || viewingAs?.email || session?.user?.name || session?.user?.email || "";

    const loadStudents = useCallback(async () => {
        try {
            const list = await apiClient.get<ViewAsTarget[]>("/api/admin/users?scope=switchable");
            setStudents(Array.isArray(list) ? list : []);
        } catch (error) {
            frontendLogger.warn("[AdminHome]", "Failed to load switchable students", { error: getErrorMessage(error) });
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 首次挂载拉取可切换学生列表以决定展示创建引导或快捷切换
        void loadStudents();
    }, [loadStudents]);

    const handleEnableOwnNotebook = async () => {
        setEnabling(true);
        setErrorMessage(undefined);
        try {
            await setAdminOwnNotebookEnabled(true);
        } catch (error) {
            setErrorMessage(t.importFlow.preferenceSaveFailed);
            frontendLogger.error("[AdminHome]", "Failed to enable admin own notebook features", { error: getErrorMessage(error) });
        } finally {
            setEnabling(false);
        }
    };

    const handleChildCreated = (created: AdminUser) => {
        const target: ViewAsTarget = {
            id: created.id,
            name: created.name ?? null,
            email: created.email,
        };
        setNewlyCreated(target);
        setCopiedAccount(false);
        setCopyFallback(null);
        setStudents((current) => {
            const prev = current ?? [];
            if (prev.some((item) => item.id === target.id)) return prev;
            return [target, ...prev];
        });
        void loadStudents();
    };

    const handleSwitchToStudent = async (target: ViewAsTarget) => {
        if (switchingId) return;
        setSwitchingId(target.id);
        try {
            const switched = await switchViewingAs(target.id, target);
            toast.success((t.admin.viewAs?.switched || "Switched to {name}'s account").replace("{name}", switched.name || switched.email));
            navigateAfterViewAsChange("/");
        } catch (error) {
            frontendLogger.error("[AdminHome]", "Failed to switch to student account", { error: getErrorMessage(error) });
            toast.error(t.admin.viewAs?.enterFailed || t.common.error);
            setSwitchingId(null);
        }
    };

    const handleCopyAccount = async (email: string) => {
        try {
            await navigator.clipboard.writeText(email);
            setCopiedAccount(true);
            setCopyFallback(null);
            setTimeout(() => setCopiedAccount(false), 2000);
        } catch {
            setCopyFallback(t.home.adminChildCreatedCopyFallback.replace("{email}", email));
        }
    };

    const visibleStudents = students?.slice(0, MAX_QUICK_SWITCH_STUDENTS) ?? [];
    const hasMoreStudents = (students?.length ?? 0) > MAX_QUICK_SWITCH_STUDENTS;

    return (
        <main className="min-h-screen">
            <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 md:px-8 md:py-8">
                <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-600 via-indigo-500 to-violet-500 p-5 text-white shadow-lg shadow-indigo-500/20 md:p-7">
                    <div className="pointer-events-none absolute -right-10 -top-12 h-44 w-44 rounded-full bg-white/10 blur-2xl" />
                    <div className="pointer-events-none absolute -bottom-16 right-24 h-40 w-40 rounded-full bg-fuchsia-300/20 blur-2xl" />

                    <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
                        <div className="space-y-1.5">
                            <h1 className="text-xl font-bold tracking-tight md:text-2xl">
                                {greeting}{name && `${language === "zh" ? "，" : ", "}${name}`}
                            </h1>
                            <p className="max-w-xl text-sm text-white/85">{t.home.adminHeroSubtitle}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                            <Button
                                type="button"
                                variant="secondary"
                                className="gap-1.5 font-medium"
                                data-testid="admin-home-create-child"
                                onClick={() => setCreateOpen(true)}
                            >
                                <UserPlus className="h-4 w-4" />
                                {t.home.adminCreateChild}
                            </Button>
                            <Link href="/admin">
                                <Button
                                    variant="ghost"
                                    className="gap-1.5 border border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                                >
                                    <Shield className="h-4 w-4" />
                                    {t.home.adminOpenDashboard}
                                </Button>
                            </Link>
                            <Link href="/banks">
                                <Button
                                    variant="ghost"
                                    className="gap-1.5 border border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                                >
                                    <LibraryBig className="h-4 w-4" />
                                    {t.home.adminOpenBanks}
                                </Button>
                            </Link>
                        </div>
                    </div>
                </section>

                {newlyCreated && (
                    <div
                        className="rounded-xl border border-green-500/40 bg-green-500/10 p-4 text-sm"
                        role="status"
                        data-testid="admin-home-created-banner"
                    >
                        <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5">
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />
                                <div className="space-y-1.5">
                                    <p className="font-medium text-green-800 dark:text-green-300">
                                        {t.home.adminChildCreatedTitle.replace("{name}", newlyCreated.name || newlyCreated.email)}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {t.home.adminChildCreatedDesc.replace("{email}", newlyCreated.email)}
                                    </p>
                                    {copyFallback && (
                                        <p className="text-xs font-mono text-foreground">{copyFallback}</p>
                                    )}
                                    <div className="flex flex-wrap gap-2 pt-1">
                                        <Button
                                            type="button"
                                            size="sm"
                                            className="h-7 text-xs"
                                            disabled={switchingId !== null}
                                            data-testid="admin-home-switch-created"
                                            onClick={() => void handleSwitchToStudent(newlyCreated)}
                                        >
                                            {switchingId === newlyCreated.id ? (
                                                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                                            ) : (
                                                <ArrowRight className="mr-1 h-3.5 w-3.5" />
                                            )}
                                            {switchingId === newlyCreated.id ? t.home.adminChildCreatedSwitching : t.home.adminChildCreatedSwitch}
                                        </Button>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="outline"
                                            className="h-7 text-xs"
                                            onClick={() => void handleCopyAccount(newlyCreated.email)}
                                        >
                                            {copiedAccount ? (
                                                <Check className="mr-1 h-3.5 w-3.5 text-green-600" />
                                            ) : (
                                                <Copy className="mr-1 h-3.5 w-3.5" />
                                            )}
                                            {copiedAccount ? t.home.adminChildCreatedCopied : t.home.adminChildCreatedCopy}
                                        </Button>
                                    </div>
                                </div>
                            </div>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 w-7 shrink-0 p-0"
                                aria-label={t.home.adminChildCreatedDismiss}
                                onClick={() => setNewlyCreated(null)}
                            >
                                <X className="h-4 w-4" />
                            </Button>
                        </div>
                    </div>
                )}

                {students !== null && students.length === 0 && (
                    <Card className="border-primary/30 bg-primary/5" data-testid="admin-home-child-guide">
                        <CardHeader className="pb-3">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-2.5">
                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                                        <UserPlus className="h-5 w-5" />
                                    </div>
                                    <CardTitle className="text-base">{t.home.adminChildGuideTitle}</CardTitle>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    className="gap-1.5"
                                    data-testid="admin-home-guide-create-btn"
                                    onClick={() => setCreateOpen(true)}
                                >
                                    <UserPlus className="h-4 w-4" />
                                    {t.home.adminChildGuideAction}
                                </Button>
                            </div>
                        </CardHeader>
                        <CardContent>
                            <ol className="grid grid-cols-1 gap-2.5 text-xs leading-relaxed text-muted-foreground md:grid-cols-3">
                                <li className="rounded-lg border bg-background/80 p-3">
                                    <span className="mb-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary">1</span>
                                    <p>{t.home.adminChildGuideStep1}</p>
                                </li>
                                <li className="rounded-lg border bg-background/80 p-3">
                                    <span className="mb-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary">2</span>
                                    <p>{t.home.adminChildGuideStep2}</p>
                                </li>
                                <li className="rounded-lg border bg-background/80 p-3">
                                    <span className="mb-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary">3</span>
                                    <p>{t.home.adminChildGuideStep3}</p>
                                </li>
                            </ol>
                        </CardContent>
                    </Card>
                )}

                {students !== null && students.length > 0 && (
                    <Card data-testid="admin-home-child-quick-switch">
                        <CardHeader className="pb-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                    <CardTitle className="text-base">
                                        {t.home.adminChildrenTitle.replace("{count}", String(students.length))}
                                    </CardTitle>
                                    <CardDescription className="mt-1 text-xs">
                                        {t.home.adminChildrenDesc}
                                    </CardDescription>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="gap-1.5"
                                    onClick={() => setCreateOpen(true)}
                                >
                                    <UserPlus className="h-3.5 w-3.5" />
                                    {t.home.adminCreateChild}
                                </Button>
                            </div>
                        </CardHeader>
                        <CardContent className="flex flex-wrap items-center gap-2">
                            {visibleStudents.map((student) => (
                                <Button
                                    key={student.id}
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    className="gap-1.5"
                                    disabled={switchingId !== null}
                                    onClick={() => void handleSwitchToStudent(student)}
                                >
                                    {switchingId === student.id ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                        <Users className="h-3.5 w-3.5 text-primary" />
                                    )}
                                    <span>{student.name || student.email}</span>
                                </Button>
                            ))}
                            {hasMoreStudents && (
                                <Link href="/admin" className="text-xs font-medium text-primary hover:underline">
                                    {t.home.adminChildrenViewAll}
                                </Link>
                            )}
                        </CardContent>
                    </Card>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <Link href="/admin" className="group block">
                        <Card className="h-full transition-colors group-hover:border-primary/40 group-hover:bg-accent/30">
                            <CardHeader className="pb-2">
                                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                                    <Shield className="h-5 w-5" />
                                </div>
                                <CardTitle className="flex items-center justify-between text-base">
                                    <span>{t.home.adminDashboardTitle}</span>
                                    <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <CardDescription className="text-xs leading-relaxed">
                                    {t.home.adminDashboardDesc}
                                </CardDescription>
                            </CardContent>
                        </Card>
                    </Link>

                    <Link href="/banks" className="group block">
                        <Card className="h-full transition-colors group-hover:border-primary/40 group-hover:bg-accent/30">
                            <CardHeader className="pb-2">
                                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                                    <LibraryBig className="h-5 w-5" />
                                </div>
                                <CardTitle className="flex items-center justify-between text-base">
                                    <span>{t.home.adminBanksTitle}</span>
                                    <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <CardDescription className="text-xs leading-relaxed">
                                    {t.home.adminBanksDesc}
                                </CardDescription>
                            </CardContent>
                        </Card>
                    </Link>

                    <Link href="/admin" className="group block">
                        <Card className="h-full transition-colors group-hover:border-primary/40 group-hover:bg-accent/30">
                            <CardHeader className="pb-2">
                                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                                    <Users className="h-5 w-5" />
                                </div>
                                <CardTitle className="flex items-center justify-between text-base">
                                    <span>{t.home.adminSwitchStudentTitle}</span>
                                    <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                                </CardTitle>
                            </CardHeader>
                            <CardContent>
                                <CardDescription className="text-xs leading-relaxed">
                                    {t.home.adminSwitchStudentDesc}
                                </CardDescription>
                            </CardContent>
                        </Card>
                    </Link>
                </div>

                <Card className="border-dashed">
                    <CardContent className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                <SlidersHorizontal className="h-4 w-4" />
                            </div>
                            <div className="space-y-1">
                                <p className="text-sm font-medium">{t.home.adminEnableOwnTitle}</p>
                                <p className="text-xs text-muted-foreground">{t.home.adminEnableOwnDesc}</p>
                                {errorMessage && (
                                    <p className="text-xs text-destructive" role="alert">{errorMessage}</p>
                                )}
                            </div>
                        </div>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="shrink-0"
                            disabled={enabling}
                            onClick={() => void handleEnableOwnNotebook()}
                        >
                            {enabling ? t.home.adminEnableOwnEnabling : t.home.adminEnableOwnAction}
                        </Button>
                    </CardContent>
                </Card>
            </div>

            <AdminCreateUserDialog
                open={createOpen}
                onOpenChange={setCreateOpen}
                onCreated={handleChildCreated}
            />
        </main>
    );
}
