"use client";

import Link from "next/link";
import { BookOpen, Home } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";

/** 站内无效路由的兜底页面：中英文提示，并提供返回首页与错题本的入口 */
export default function NotFoundPage() {
    const { t } = useLanguage();

    return (
        <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 px-4 text-center">
            <p className="text-5xl font-bold text-muted-foreground" aria-hidden>404</p>
            <h1 className="text-xl font-semibold">{t.notFoundPage.title}</h1>
            <p className="text-sm text-muted-foreground">{t.notFoundPage.desc}</p>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                <Button asChild>
                    <Link href="/">
                        <Home className="mr-2 h-4 w-4" />
                        {t.notFoundPage.home}
                    </Link>
                </Button>
                <Button variant="outline" asChild>
                    <Link href="/notebooks">
                        <BookOpen className="mr-2 h-4 w-4" />
                        {t.notFoundPage.notebooks}
                    </Link>
                </Button>
            </div>
        </main>
    );
}
