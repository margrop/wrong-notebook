"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { copyText } from "@/lib/clipboard";
import { toast } from "@/lib/feedback";
import type { WeChatShareGuidePayload } from "@/lib/share-page";

interface WeChatShareGuideProps {
    guide: WeChatShareGuidePayload | null;
    onClose: () => void;
}

/**
 * 微信内置浏览器分享引导浮层：
 * 微信禁止网页直接弹出系统转发菜单，因此在完成/尝试复制链接后，引导用户点击微信右上角「···」。
 */
export function WeChatShareGuide({ guide, onClose }: WeChatShareGuideProps) {
    const { t } = useLanguage();
    const inputRef = useRef<HTMLInputElement>(null);
    const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

    const selectAllUrl = useCallback(() => {
        const input = inputRef.current;
        if (!input || !guide) return;
        input.focus();
        input.select();
        try {
            input.setSelectionRange(0, guide.url.length);
        } catch {
            // 部分测试环境或不支持 setSelectionRange 的元素忽略
        }
    }, [guide]);

    const handleClose = useCallback(() => {
        setCopiedUrl(null);
        onClose();
    }, [onClose]);

    useEffect(() => {
        if (!guide) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") handleClose();
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [guide, handleClose]);

    useEffect(() => {
        if (!guide || guide.copied) return;
        const timer = window.setTimeout(selectAllUrl, 0);
        return () => window.clearTimeout(timer);
    }, [guide, selectAllUrl]);

    if (!guide) return null;

    const isCopied = guide.copied || copiedUrl === guide.url;

    const handleCopy = async () => {
        selectAllUrl();
        const ok = await copyText(guide.url, () => {
            selectAllUrl();
        });
        if (ok) {
            setCopiedUrl(guide.url);
            toast.success(t.app.shareCopied);
        }
    };

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={t.app.wechatShareTitle}
            className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px]"
            onClick={handleClose}
        >
            <div className="mx-auto flex max-w-6xl flex-col items-end px-4 pt-3 md:px-8">
                <svg
                    viewBox="0 0 64 56"
                    className="mr-2 h-14 w-16 text-white drop-shadow"
                    fill="none"
                    aria-hidden="true"
                >
                    <path
                        d="M12 48 C24 32, 38 22, 52 8"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray="5 5"
                    />
                    <path
                        d="M40 8 L53 7 L52 20"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </svg>

                <div
                    className="mt-2 w-full max-w-xs rounded-2xl border bg-card p-4 text-card-foreground shadow-xl"
                    onClick={(event) => event.stopPropagation()}
                >
                    <div className="flex items-start justify-between gap-2">
                        <h2 className="text-base font-semibold">{t.app.wechatShareTitle}</h2>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="-mr-1.5 -mt-1.5 h-7 w-7 rounded-full"
                            onClick={handleClose}
                            aria-label={t.app.wechatShareClose}
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                        {t.app.wechatShareDesc}
                    </p>

                    {isCopied ? (
                        <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                            <Check className="h-3.5 w-3.5 shrink-0" />
                            <span>{t.app.shareCopied}</span>
                        </div>
                    ) : (
                        <div className="mt-3 flex items-center gap-2">
                            <input
                                ref={inputRef}
                                type="text"
                                readOnly
                                value={guide.url}
                                onClick={selectAllUrl}
                                onFocus={selectAllUrl}
                                className="min-w-0 flex-1 rounded-md border bg-muted/50 px-2.5 py-1.5 text-xs text-foreground select-all"
                                aria-label={t.app.shareCopyManual}
                            />
                            <Button type="button" size="sm" variant="secondary" onClick={() => void handleCopy()}>
                                <Copy className="mr-1 h-3.5 w-3.5" />
                                {t.app.wechatShareCopyLink}
                            </Button>
                        </div>
                    )}

                    <div className="mt-3 flex justify-end">
                        <Button type="button" size="sm" className="w-full" onClick={handleClose}>
                            {t.app.wechatShareClose}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
}
