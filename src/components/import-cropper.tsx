"use client";

import { useEffect, useEffectEvent, useState } from "react";
import dynamic from "next/dynamic";

const ImageCropper = dynamic(() => import("@/components/image-cropper").then((m) => m.ImageCropper), { ssr: false });
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useLanguage } from "@/contexts/LanguageContext";
import { getErrorMessage } from "@/lib/error-message";
import { toast } from "@/lib/feedback";
import type { useQuestionImport } from "@/lib/hooks/use-question-import";
import { prepareImage } from "@/lib/image-pipeline";
import type { PreparedImage } from "@/lib/image-pipeline";
import { MAX_QUESTION_PARTS, renderRegions } from "@/lib/import/question-import-flow";
import type { ImageRegion } from "@/lib/image-crop";

type ImportFlow = ReturnType<typeof useQuestionImport>;

// 独立解码暂存的原图，保留正在框选的下一张及其选框、旋转和擦除记录。
function PartEditor({ file, onClose, onSave }: NonNullable<ImportFlow["partEditor"]>) {
    const { t } = useLanguage();
    const [prepared, setPrepared] = useState<PreparedImage>();
    const [saving, setSaving] = useState(false);
    const fail = useEffectEvent((error: unknown) => {
        toast.error(getErrorMessage(error));
        onClose();
    });
    useEffect(() => {
        let active = true;
        let decoded: PreparedImage | undefined;
        prepareImage(file).then((image) => {
            if (!active) return image.dispose();
            decoded = image;
            setPrepared(image);
        }, (error) => {
            if (active) fail(error);
        });
        return () => {
            active = false;
            decoded?.dispose();
        };
    }, [file]);

    const save = async ([region]: ImageRegion[]) => {
        if (!prepared || saving) return;
        setSaving(true);
        try {
            const [image] = await renderRegions(prepared, [region]);
            onSave(image);
        } catch (error) {
            toast.error(getErrorMessage(error));
            setSaving(false);
        }
    };
    return prepared ? (
        <ImageCropper open editingPart imageSrc={prepared.previewUrl} allowMulti={false}
            onClose={() => { if (!saving) onClose(); }} onRegionsSelected={save} />
    ) : (
        <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
            <DialogContent><DialogTitle>{t.upload.stages.read}</DialogTitle></DialogContent>
        </Dialog>
    );
}

export function ImportCropper({ flow }: { flow: ImportFlow }) {
    const count = flow.parts.length;
    return (
        <>
            {flow.croppingImage && (
                <ImageCropper
                    imageSrc={flow.croppingImage}
                    open={flow.isCropperOpen}
                    onClose={flow.closeCropper}
                    onRegionsSelected={flow.cropRegions}
                    allowMulti={count === 0}
                    onAutoSplit={count === 0 ? flow.autoSplitImage : undefined}
                    onAddPart={count < MAX_QUESTION_PARTS - 1 ? flow.addPart : undefined}
                    onContinueFile={flow.continueFile}
                    partControls={flow.partControls}
                    partCount={count}
                />
            )}
            {flow.partEditor && <PartEditor {...flow.partEditor} />}
        </>
    );
}
