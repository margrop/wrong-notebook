"use client";

import { useCallback, useEffect, useState } from "react";
import { getSession, signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AuthShell } from "@/components/auth-shell";
import { SetupGuide } from "@/components/initialize/setup-guide";
import { LoginHelp } from "@/components/login-help";
import { useLanguage } from "@/contexts/LanguageContext";
import { TOO_MANY_ATTEMPTS } from "@/lib/auth-errors";
import { frontendLogger } from "@/lib/frontend-logger";
import { usePageTitle } from "@/lib/page-title";

export default function LoginPage() {
    const router = useRouter();
    const { t } = useLanguage();
    usePageTitle(t.pageTitle.login);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [allowRegistration, setAllowRegistration] = useState<boolean | null>(null);
    // 尚未创建管理员时提示使用初始化链接；未知时按已初始化处理，不显示提示
    const [initialized, setInitialized] = useState(true);

    const checkRegistrationStatus = useCallback(async () => {
        try {
            const res = await fetch("/api/register/status");
            const data = await res.json();
            setAllowRegistration(data.allowRegistration === true);
            const isInit = data.initialized !== false;
            setInitialized(isInit);
            if (!isInit) {
                router.replace("/initialize");
            }
        } catch (error) {
            frontendLogger.error('[Login]', 'Failed to check registration status', { error });
            setAllowRegistration(false); // 无法确认时按关闭处理，不显示可能打不开的注册入口
        }
    }, [router]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 数据请求：进入页面时获取是否开放注册
        checkRegistrationStatus();
    }, [checkRegistrationStatus]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");

        try {
            const result = await signIn("credentials", {
                redirect: false,
                email,
                password,
            });

            if (result?.error === TOO_MANY_ATTEMPTS) {
                setError(t.auth?.login?.tooManyAttempts || 'Too many failed attempts, please try again later');
            } else if (result?.error || result?.ok === false) {
                setError(t.auth?.login?.failed || 'Login failed');
            } else {
                // 管理员开启本人错题本时直接进入学习首页，否则进入管理后台；学生落在学习首页
                const session = await getSession();
                if (!session?.user) {
                    setError(
                        t.auth?.login?.cookieBlocked
                        || 'Sign-in succeeded, but the browser did not save the session cookie. Check HTTP/HTTPS and NEXTAUTH_URL settings, or allow cookies.',
                    );
                    return;
                }
                let targetPath = "/";
                if (session.user.role === "admin") {
                    targetPath = "/admin";
                    try {
                        const userRes = await fetch("/api/user");
                        if (userRes.ok) {
                            const userData = await userRes.json() as { adminOwnNotebookEnabled?: boolean };
                            if (userData.adminOwnNotebookEnabled === true) {
                                targetPath = "/";
                            }
                        }
                    } catch {
                        // 查询失败时回退到默认管理后台路径
                    }
                }
                router.push(targetPath);
                router.refresh();
            }
        } catch {
            setError(t.auth?.login?.error || 'An error occurred');
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthShell>
            <Card className="w-full rounded-2xl border-0 shadow-xl shadow-indigo-500/5 ring-1 ring-border">
                <CardHeader>
                    <CardTitle className="text-2xl text-center">
                        {t.auth?.login?.title || 'Login'}
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    {!initialized ? (
                        <div className="space-y-4">
                            <SetupGuide />
                            <Button asChild size="lg" className="w-full" data-testid="go-initialize-button">
                                <Link href="/initialize">{t.auth.initialize.goInitialize}</Link>
                            </Button>
                        </div>
                    ) : (
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="space-y-2">
                            <label htmlFor="email" className="text-sm font-medium">
                                {t.auth?.email || 'Email'}
                            </label>
                            <Input
                                id="email"
                                name="email"
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                autoComplete="email"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                required
                            />
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="password" className="text-sm font-medium">
                                {t.auth?.password || 'Password'}
                            </label>
                            <PasswordInput
                                id="password"
                                name="password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                autoComplete="current-password"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                required
                            />
                        </div>
                        {error && (
                            <div className="rounded-lg bg-destructive/10 px-3 py-2 text-center text-sm text-destructive">{error}</div>
                        )}
                        <Button type="submit" size="lg" className="w-full" disabled={loading}>
                            {loading
                                ? (t.auth?.login?.loggingIn || 'Logging in...')
                                : (t.auth?.login?.action || 'Login')}
                        </Button>
                        <LoginHelp allowRegistration={allowRegistration} />
                    </form>
                    )}
                </CardContent>
            </Card>
        </AuthShell>
    );
}
