"use client";

import { BookOpen, Loader2, Users } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { cn } from "@/lib/utils";

export type SetupUsageMode = "self" | "family";

interface UsageModeStepProps {
    value: SetupUsageMode | null;
    saving: boolean;
    onSelect: (mode: SetupUsageMode) => void;
}

/** 安装向导分流：区分单人自学者与帮孩子管理的家长/老师 */
export function UsageModeStep({ value, saving, onSelect }: UsageModeStepProps) {
    const { t } = useLanguage();

    const options: Array<{
        mode: SetupUsageMode;
        title: string;
        desc: string;
        icon: typeof BookOpen;
        testId: string;
    }> = [
        {
            mode: "self",
            title: t.setup.usage.selfTitle,
            desc: t.setup.usage.selfDesc,
            icon: BookOpen,
            testId: "setup-usage-self",
        },
        {
            mode: "family",
            title: t.setup.usage.familyTitle,
            desc: t.setup.usage.familyDesc,
            icon: Users,
            testId: "setup-usage-family",
        },
    ];

    return (
        <div className="space-y-4">
            <div className="space-y-1">
                <h2 className="text-lg font-semibold">{t.setup.usage.title}</h2>
                <p className="text-sm text-muted-foreground">{t.setup.usage.desc}</p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
                {options.map(({ mode, title, desc, icon: Icon, testId }) => {
                    const selected = value === mode;
                    return (
                        <button
                            key={mode}
                            type="button"
                            data-testid={testId}
                            disabled={saving}
                            onClick={() => onSelect(mode)}
                            className={cn(
                                "flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors hover:border-primary/60 hover:bg-accent/40 disabled:pointer-events-none disabled:opacity-60",
                                selected ? "border-primary bg-primary/5 ring-1 ring-primary/30" : "border-border bg-card",
                            )}
                        >
                            <div className="flex w-full items-center justify-between gap-2">
                                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                    {saving && selected ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    ) : (
                                        <Icon className="h-4 w-4" />
                                    )}
                                </span>
                            </div>
                            <div className="space-y-1">
                                <p className="text-sm font-semibold text-foreground">{title}</p>
                                <p className="text-xs leading-relaxed text-muted-foreground">{desc}</p>
                            </div>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
