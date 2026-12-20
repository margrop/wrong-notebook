"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { AuthShell } from "@/components/auth-shell";
import { InitializeForm } from "@/components/initialize/initialize-form";
import { SetupGuide } from "@/components/initialize/setup-guide";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/contexts/LanguageContext";
import { frontendLogger } from "@/lib/frontend-logger";
import { usePageTitle } from "@/lib/page-title";
import { parseSetupTokenInput } from "@/lib/setup-token-input";

/** 全新安装时通过一次性初始化链接（/initialize?token=…）或直接粘贴令牌创建第一个管理员 */
function InitializeContent() {
    const { t } = useLanguage();
    const texts = t.auth.initialize;
    const urlToken = parseSetupTokenInput(useSearchParams().get("token") || "");
    const [manualToken, setManualToken] = useState("");
    const [useManualEntry, setUseManualEntry] = useState(false);
    const [tokenInput, setTokenInput] = useState("");
    const [tokenError, setTokenError] = useState("");
    const [initialized, setInitialized] = useState<boolean | null>(null);

    const activeToken = useManualEntry ? manualToken : (urlToken || manualToken);

    useEffect(() => {
        fetch("/api/register/status")
            .then((res) => res.json())
            .then((data: { initialized?: boolean }) => setInitialized(data.initialized === true))
            .catch((error) => {
                frontendLogger.error('[Initialize]', 'Failed to check initialization status', { error });
                // 状态未知时仍显示表单，由服务端校验
                setInitialized(false);
            });
    }, []);

    const handleTokenSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const extracted = parseSetupTokenInput(tokenInput);
        if (!extracted) {
            setTokenError(texts.tokenEmpty);
            return;
        }
        setTokenError("");
        setManualToken(extracted);
        setUseManualEntry(true);
    };

    const handleChangeToken = () => {
        setTokenInput(activeToken);
        setManualToken("");
        setUseManualEntry(true);
        setTokenError("");
    };

    if (initialized === null) {
        return <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
    }
    if (initialized) {
        return (
            <div className="space-y-4 py-2 text-center">
                <p className="text-muted-foreground">{texts.alreadyInitialized}</p>
                <Link href="/login" className="text-primary hover:underline">{texts.goLogin}</Link>
            </div>
        );
    }
    if (!activeToken) {
        return (
            <div className="space-y-4">
                <SetupGuide />
                <form onSubmit={handleTokenSubmit} className="space-y-3" data-testid="setup-token-entry">
                    <div className="space-y-2">
                        <label htmlFor="setup-token" className="text-sm font-medium">{texts.tokenLabel}</label>
                        <Input
                            id="setup-token"
                            value={tokenInput}
                            onChange={(e) => {
                                setTokenInput(e.target.value);
                                if (tokenError) setTokenError("");
                            }}
                            placeholder={texts.tokenPlaceholder}
                            autoComplete="off"
                            spellCheck={false}
                            data-testid="setup-token-input"
                        />
                        <p className="text-xs text-muted-foreground">{texts.tokenHint}</p>
                    </div>
                    {tokenError && (
                        <div className="rounded-lg bg-destructive/10 px-3 py-2 text-center text-sm text-destructive">{tokenError}</div>
                    )}
                    <Button type="submit" size="lg" className="w-full" data-testid="setup-token-continue">
                        {texts.tokenContinue}
                    </Button>
                </form>
            </div>
        );
    }
    return (
        <InitializeForm
            token={activeToken}
            onAlreadyInitialized={() => setInitialized(true)}
            onChangeToken={handleChangeToken}
        />
    );
}

export default function InitializePage() {
    const { t } = useLanguage();
    usePageTitle(t.auth.initialize.pageTitle);

    return (
        <AuthShell>
            <Card className="w-full rounded-2xl border-0 shadow-xl shadow-indigo-500/5 ring-1 ring-border">
                <CardHeader>
                    <CardTitle className="text-2xl text-center">{t.auth.initialize.title}</CardTitle>
                </CardHeader>
                <CardContent>
                    <Suspense fallback={<div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}>
                        <InitializeContent />
                    </Suspense>
                </CardContent>
            </Card>
        </AuthShell>
    );
}
