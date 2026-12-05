"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ExamFormPreferences } from "@/lib/exam/exam-form-preferences";

interface SwitchesTitleSectionProps {
    balanceByTag: boolean;
    parallel: boolean;
    title: string;
    onUpdatePreferences: (patch: Partial<ExamFormPreferences>) => void;
    onParallelChange: (value: boolean) => void;
    onTitleChange: (value: string) => void;
}

/** 知识点均衡、A/B 卷并行开关与试卷标题 */
export function SwitchesTitleSection({
    balanceByTag,
    parallel,
    title,
    onUpdatePreferences,
    onParallelChange,
    onTitleChange,
}: SwitchesTitleSectionProps) {
    const { t } = useLanguage();
    return (
        <>
            <div className="space-y-2">
                <div className="flex items-center justify-between gap-4">
                    <Label htmlFor="exam-balance-tags">{t.exam.balanceByTag}</Label>
                    <Switch
                        id="exam-balance-tags"
                        checked={balanceByTag}
                        onCheckedChange={(value) => onUpdatePreferences({ balanceByTag: value })}
                    />
                </div>
                <p className="text-xs text-muted-foreground">{t.exam.balanceByTagHint}</p>
            </div>

            <div className="space-y-2">
                <div className="flex items-center justify-between gap-4">
                    <Label htmlFor="exam-parallel">{t.exam.parallelLabel}</Label>
                    <Switch
                        id="exam-parallel"
                        checked={parallel}
                        onCheckedChange={onParallelChange}
                    />
                </div>
                <p className="text-xs text-muted-foreground">{t.exam.parallelHint}</p>
            </div>

            <div className="space-y-2">
                <Label htmlFor="exam-title">{t.exam.titleLabel}</Label>
                <Input id="exam-title" value={title} maxLength={100} onChange={(e) => onTitleChange(e.target.value)} />
            </div>
        </>
    );
}
