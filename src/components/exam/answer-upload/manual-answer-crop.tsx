"use client";

import { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RegionSelector } from "@/components/region-selector";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ImageRegion } from "@/lib/image-crop";
import type { ExamAnswerSheet } from "@/types/api";

interface ManualAnswerCropProps {
    sheet: ExamAnswerSheet;
    /** 正在框选的题目序号（显示在提示中） */
    questionNumber: number;
    saving: boolean;
    onConfirm: (region: ImageRegion) => Promise<void>;
}

/** 在整页照片上人工框选某道题的作答区域；框选后确认交给上层裁剪并保存 */
export function ManualAnswerCrop({ sheet, questionNumber, saving, onConfirm }: ManualAnswerCropProps) {
    const { t } = useLanguage();
    const [region, setRegion] = useState<ImageRegion | null>(null);
    const messages = t.exam.answerUpload;

    return (
        <div className="space-y-2 rounded-md border p-3">
            <p className="text-xs text-muted-foreground">
                {messages.pageLabel.replace("{page}", String(sheet.page))} · {messages.drawRegion.replace("{n}", String(questionNumber))}
            </p>
            <RegionSelector
                imageSrc={sheet.image}
                regions={region ? [region] : []}
                onChange={(regions) => setRegion(regions[regions.length - 1] ?? null)}
                imageStyle={{ maxHeight: "45vh", maxWidth: "100%", objectFit: "contain" }}
            />
            <div className="flex justify-end">
                <Button size="sm" disabled={!region || saving} onClick={() => { if (region) void onConfirm(region); }}>
                    {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                    {saving ? messages.saving : messages.saveCrop}
                </Button>
            </div>
        </div>
    );
}
