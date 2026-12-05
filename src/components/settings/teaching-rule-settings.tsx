"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useLanguage } from "@/contexts/LanguageContext";
import { TEACHING_RULES } from "@/lib/ai/teaching-rules/manifest";
import { QUESTION_TYPE_NAMES_EN, QUESTION_TYPE_NAMES_ZH } from "@/lib/question/question-type";
import type { AppConfig } from "@/types/api";

/** 规则清单中的学科是中文名，映射回 i18n 的学科 key；未知学科直接显示原名 */
const SUBJECT_KEY_BY_NAME: Record<string, "math" | "english"> = { 数学: "math", 英语: "english" };

interface TeachingRuleSettingsProps {
    config: AppConfig;
    /** 按规则与语言写入覆盖文本；空字符串表示恢复默认 */
    onUpdate: (ruleId: string, language: "zh" | "en", value: string) => void;
}

/** 管理员编辑内置题型讲解规则：每条规则分别维护中英文规范，留空使用源码默认文本 */
export function TeachingRuleSettings({ config, onUpdate }: TeachingRuleSettingsProps) {
    const { t, language } = useLanguage();
    const [selectedRuleId, setSelectedRuleId] = useState(TEACHING_RULES[0]?.id ?? "");
    const rule = TEACHING_RULES.find((candidate) => candidate.id === selectedRuleId) ?? TEACHING_RULES[0];
    if (!rule) return null;

    const override = config.prompts?.teachingRules?.[rule.id];
    const questionTypeNames = language === "zh" ? QUESTION_TYPE_NAMES_ZH : QUESTION_TYPE_NAMES_EN;
    const subjectKey = SUBJECT_KEY_BY_NAME[rule.subject];
    const subjectName = subjectKey ? t.tags.subjects[subjectKey] ?? rule.subject : rule.subject;
    const zhValue = override?.zh ?? "";
    const enValue = override?.en ?? "";

    return (
        <div className="space-y-4 rounded-lg border border-border bg-muted/30 p-4">
            <div className="space-y-1">
                <Label className="text-base font-semibold">{t.settings?.prompts?.teachingRuleTitle || "Edit teaching rules by question type"}</Label>
                <p className="text-sm text-muted-foreground">
                    {t.settings?.prompts?.teachingRuleDesc || "When a subject and question type match, the rule below is injected into the solving prompt. Leave a field blank to use the default rule; custom question type instructions take precedence."}
                </p>
            </div>

            <label className="block space-y-1 text-sm">
                <span className="font-medium">{t.settings?.prompts?.teachingRuleSelect || "Select rule"}</span>
                <select
                    value={rule.id}
                    onChange={(event) => setSelectedRuleId(event.target.value)}
                    className="w-full rounded-md border border-border bg-background px-3 py-2 text-base md:text-sm"
                >
                    {TEACHING_RULES.map((candidate) => (
                        <option key={candidate.id} value={candidate.id}>
                            {candidate.subject} · {questionTypeNames[candidate.questionType] ?? candidate.questionType} ({candidate.id})
                        </option>
                    ))}
                </select>
            </label>

            <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                    <Label>{t.settings?.prompts?.teachingRuleZh || "Chinese rule"}</Label>
                    <Textarea
                        value={zhValue}
                        onChange={(event) => onUpdate(rule.id, "zh", event.target.value)}
                        placeholder={t.settings?.prompts?.teachingRuleEmptyHint || "Leave blank to use the default rule"}
                        rows={8}
                        maxLength={20_000}
                    />
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onUpdate(rule.id, "zh", "")}
                        disabled={!zhValue.trim()}
                    >
                        <RotateCcw className="mr-1 h-4 w-4" />
                        {t.settings?.prompts?.teachingRuleReset || "Reset default"}
                    </Button>
                </div>

                <div className="space-y-2">
                    <Label>{t.settings?.prompts?.teachingRuleEn || "English rule"}</Label>
                    <Textarea
                        value={enValue}
                        onChange={(event) => onUpdate(rule.id, "en", event.target.value)}
                        placeholder={t.settings?.prompts?.teachingRuleEmptyHint || "Leave blank to use the default rule"}
                        rows={8}
                        maxLength={20_000}
                    />
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onUpdate(rule.id, "en", "")}
                        disabled={!enValue.trim()}
                    >
                        <RotateCcw className="mr-1 h-4 w-4" />
                        {t.settings?.prompts?.teachingRuleReset || "Reset default"}
                    </Button>
                </div>
            </div>

            <details className="rounded-md border border-border bg-background p-3 text-sm">
                <summary className="cursor-pointer font-medium">
                    {t.settings?.prompts?.teachingRuleDefault || "View default rule"} · {subjectName}
                </summary>
                <div className="mt-3 space-y-3">
                    <div>
                        <p className="mb-1 text-xs font-medium text-muted-foreground">
                            {t.settings?.prompts?.teachingRuleZh || "Chinese rule"}
                        </p>
                        <pre className="whitespace-pre-wrap text-xs">{rule.instructions.zh}</pre>
                    </div>
                    <div>
                        <p className="mb-1 text-xs font-medium text-muted-foreground">
                            {t.settings?.prompts?.teachingRuleEn || "English rule"}
                        </p>
                        <pre className="whitespace-pre-wrap text-xs">{rule.instructions.en}</pre>
                    </div>
                </div>
            </details>
        </div>
    );
}
