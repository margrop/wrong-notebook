"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { copyText } from "@/lib/clipboard";
import { toast } from "@/lib/feedback";
import type { ManualCopySharePayload } from "@/lib/share-page";

interface ShareFallbackDialogProps {
    target: ManualCopySharePayload | null;
    onClose: () => void;
}

/**
 * 分享回退弹窗：当系统/浏览器分享和后台自动复制都不可用时，
 * 自动全选完整地址并提供显式的「复制链接」按钮，替代浏览器原生 window.prompt。
 */
export function ShareFallbackDialog({ target, onClose }: ShareFallbackDialogProps) {
    const { t } = useLanguage();
    const inputRef = useRef<HTMLInputElement>(null);
    const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

    const selectAllUrl = useCallback(() => {
        const input = inputRef.current;
        if (!input || !target) return;
        input.focus();
        input.select();
        try {
            input.setSelectionRange(0, target.url.length);
        } catch {
            // 部分测试环境或不支持 setSelectionRange 的元素忽略
        }
    }, [target]);

    useEffect(() => {
        if (!target) return;
        const timer = window.setTimeout(selectAllUrl, 0);
        return () => window.clearTimeout(timer);
    }, [target, selectAllUrl]);

    if (!target) return null;

    const isCopied = copiedUrl === target.url;

    const handleClose = () => {
        setCopiedUrl(null);
        onClose();
    };

    const handleCopy = async () => {
        selectAllUrl();
        const ok = await copyText(target.url, () => {
            selectAllUrl();
        });
        if (ok) {
            setCopiedUrl(target.url);
            toast.success(t.app.shareCopied);
        }
    };

    return (
        <Dialog open={Boolean(target)} onOpenChange={(open) => { if (!open) handleClose(); }}>
            <DialogContent
                className="max-w-md"
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    selectAllUrl();
                }}
            >
                <DialogHeader className="text-left">
                    <DialogTitle>{t.app.shareFallbackTitle}</DialogTitle>
                    <DialogDescription>{t.app.shareFallbackDesc}</DialogDescription>
                </DialogHeader>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                        ref={inputRef}
                        type="text"
                        readOnly
                        value={target.url}
                        onClick={selectAllUrl}
                        onFocus={selectAllUrl}
                        aria-label={t.app.shareCopyManual}
                        className="min-w-0 flex-1 rounded-lg border bg-muted/50 px-3 py-2 text-sm text-foreground select-all focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <Button
                        type="button"
                        onClick={() => void handleCopy()}
                        className="shrink-0 gap-1.5"
                    >
                        {isCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                        {isCopied ? t.app.shareCopied : t.app.wechatShareCopyLink}
                    </Button>
                </div>

                <DialogFooter>
                    <Button type="button" variant="outline" onClick={handleClose}>
                        {t.app.shareFallbackClose}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
