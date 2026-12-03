"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface LoadErrorStateProps {
    title: string;
    description: string;
    retryLabel: string;
    onRetry: () => void;
}

/** 列表数据加载失败时的提示与重试入口，避免误导性空态或永久骨架屏 */
export function LoadErrorState({ title, description, retryLabel, onRetry }: LoadErrorStateProps) {
    return (
        <div className="rounded-2xl border border-destructive/30 bg-card p-6 text-center">
            <AlertTriangle className="mx-auto h-8 w-8 text-destructive" />
            <p className="mt-3 font-medium">{title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                {retryLabel}
            </Button>
        </div>
    );
}
