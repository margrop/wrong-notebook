"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { PageLoading } from "@/components/ui/page-loading";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import type { Notebook } from "@/types/api";

interface NotebookEntryRedirectProps {
    /** 仅有一个错题本时直接跳转的子路径，例如 "study?mode=review" 或 "exams" */
    targetSubpath: string;
}

/**
 * 旧一级入口（/review、/practice、/exams）的兼容重定向：
 * - 若账号下只有 1 个错题本，直接进入该错题本的对应 Tab；
 * - 若有多个或尚未创建错题本，跳转到错题本列表页由用户先选择具体错题本。
 */
export function NotebookEntryRedirect({ targetSubpath }: NotebookEntryRedirectProps) {
    const router = useRouter();
    const { t } = useLanguage();

    useEffect(() => {
        let cancelled = false;
        apiClient.get<Notebook[]>("/api/notebooks")
            .then((notebooks) => {
                if (cancelled) return;
                if (notebooks.length === 1) {
                    router.replace(`/notebooks/${notebooks[0].id}/${targetSubpath}`);
                } else {
                    router.replace("/notebooks");
                }
            })
            .catch(() => {
                if (!cancelled) router.replace("/notebooks");
            });
        return () => { cancelled = true; };
    }, [router, targetSubpath]);

    return <PageLoading label={t.common.loading} />;
}
