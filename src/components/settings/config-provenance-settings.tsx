"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Loader2, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import type { ConfigProvenanceEntry } from "@/lib/config/provenance";

/** 管理后台：可折叠的脱敏配置来源视图（env / app-config.json / default） */
export function ConfigProvenanceSettings() {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [entries, setEntries] = useState<ConfigProvenanceEntry[] | null>(null);
    const [error, setError] = useState(false);

    const toggle = async () => {
        const nextOpen = !open;
        setOpen(nextOpen);
        if (nextOpen && entries === null && !loading) {
            setLoading(true);
            setError(false);
            try {
                const res = await apiClient.get<{ entries: ConfigProvenanceEntry[] }>("/api/admin/config-provenance");
                setEntries(res.entries || []);
            } catch {
                setError(true);
            } finally {
                setLoading(false);
            }
        }
    };

    const sourceLabel = (source: ConfigProvenanceEntry["source"]) => {
        if (source === "env") return t.settings.configProvenance.sourceEnv;
        if (source === "app-config.json") return t.settings.configProvenance.sourceFile;
        return t.settings.configProvenance.sourceDefault;
    };

    return (
        <div className="rounded-lg border bg-card" data-testid="config-provenance-card">
            <Button
                type="button"
                variant="ghost"
                className="flex w-full items-center justify-between px-4 py-3 text-left"
                onClick={() => void toggle()}
            >
                <span className="flex items-center gap-2 text-sm font-medium">
                    <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
                    {t.settings.configProvenance.title}
                </span>
                {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </Button>

            {open && (
                <div className="space-y-2 border-t px-4 py-3">
                    <p className="text-xs text-muted-foreground">{t.settings.configProvenance.desc}</p>
                    {loading && (
                        <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            {t.common.loading}
                        </div>
                    )}
                    {error && (
                        <p className="text-xs text-destructive">{t.settings.configProvenance.loadFailed}</p>
                    )}
                    {entries && (
                        <div className="divide-y rounded-md border text-xs">
                            {entries.map((entry) => (
                                <div key={entry.key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                                    <div className="min-w-0">
                                        <span className="font-mono font-medium text-foreground">{entry.key}</span>
                                        <span className="ml-2 text-muted-foreground">{entry.value}</span>
                                    </div>
                                    <Badge variant={entry.source === "env" ? "default" : entry.source === "app-config.json" ? "secondary" : "outline"}>
                                        {sourceLabel(entry.source)}
                                    </Badge>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
