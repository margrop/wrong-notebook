"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowRight, LibraryBig, Shield, SlidersHorizontal, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import { useNavigationPreferences } from "@/contexts/NavigationPreferencesContext";
import { getErrorMessage } from "@/lib/error-message";
import { frontendLogger } from "@/lib/frontend-logger";

const subscribeNothing = () => () => {};

/** 管理员关闭「启用本人错题录入与管理」时展示的精简首页 */
export function AdminHomeView() {
    const { t, language } = useLanguage();
    const { data: session } = useSession();
    const { setAdminOwnNotebookEnabled } = useNavigationPreferences();
    const [enabling, setEnabling] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string>();
    // 问候语依赖本地时间，服务端渲染时返回 null，避免两端渲染不一致
    const hour = useSyncExternalStore(subscribeNothing, () => new Date().getHours(), () => null);

    const greeting = hour === null
        ? t.common.welcome.replace(/[，,\s]+$/, "")
        : hour < 12 ? t.home.greetingMorning
            : hour < 18 ? t.home.greetingAfternoon
                : t.home.greetingEvening;
    const name = session?.user?.name || session?.user?.email || "";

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
                            <Link href="/admin">
                                <Button variant="secondary" className="gap-1.5 font-medium">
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
        </main>
    );
}
