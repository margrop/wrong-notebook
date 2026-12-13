"use client";

import { useState } from "react";
import { ClipboardPaste, FileSpreadsheet, FileText, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ImportFileButton } from "@/components/import-file-button";
import { useLanguage } from "@/contexts/LanguageContext";
import { downloadBlobFile } from "@/lib/download-file";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { getErrorMessage } from "@/lib/error-message";
import { BANK_FILE_TYPES } from "@/lib/import/file-read";
import type { ImportFileTypeDef } from "@/lib/import/file-read";
import { buildCsvTemplate, buildXlsxTemplate } from "@/lib/import/file-parsers/table-template";

interface FileImportPickViewProps {
    onFile: (file: File, type: ImportFileTypeDef) => Promise<void>;
    onPaste?: (rawText: string) => Promise<void>;
}

/** 选择文件视图：上传区、直接粘贴 JSON/CSV 入口与 Excel / CSV 模板下载 */
export function FileImportPickView({ onFile, onPaste }: FileImportPickViewProps) {
    const { t } = useLanguage();
    const [pastedText, setPastedText] = useState("");
    const formatList = BANK_FILE_TYPES.map((type) => type.extensions.join(" / ")).join("、");

    const handleDownloadCsvTemplate = async () => {
        try {
            await downloadBlobFile(new Blob([buildCsvTemplate()], { type: "text/csv;charset=utf-8" }), "question-template.csv");
        } catch (error) {
            frontendLogger.error("[FileImport]", "Download CSV template failed", { error: getErrorMessage(error) });
            toast.error(t.fileImport.templateFailed);
        }
    };

    const handleDownloadXlsxTemplate = async () => {
        try {
            const blob = await buildXlsxTemplate();
            await downloadBlobFile(blob, "question-template.xlsx");
        } catch (error) {
            frontendLogger.error("[FileImport]", "Build xlsx template failed", { error: getErrorMessage(error) });
            toast.error(t.fileImport.templateFailed);
        }
    };

    return (
        <div className="space-y-4">
            <div className="rounded-xl border border-dashed p-6 text-center">
                <Upload className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
                <p className="mb-1 text-sm font-medium">{t.fileImport.pickHint}</p>
                <p className="mb-4 text-xs text-muted-foreground">{t.fileImport.supportedFormats.replace("{formats}", formatList)}</p>
                <ImportFileButton types={BANK_FILE_TYPES} onFile={onFile} />
            </div>
            {onPaste && (
                <div className="space-y-2 rounded-xl border bg-muted/20 p-4">
                    <div className="flex items-center gap-1.5 text-sm font-medium">
                        <ClipboardPaste className="h-4 w-4 text-muted-foreground" />
                        <span>{t.fileImport.pasteTitle}</span>
                    </div>
                    <Textarea
                        value={pastedText}
                        onChange={(event) => setPastedText(event.target.value)}
                        placeholder={t.fileImport.pastePlaceholder}
                        rows={4}
                        className="font-mono text-xs"
                        data-testid="file-import-paste-input"
                    />
                    <div className="flex justify-end">
                        <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={!pastedText.trim()}
                            onClick={() => void onPaste(pastedText)}
                            data-testid="file-import-paste-submit"
                        >
                            {t.fileImport.pasteSubmit}
                        </Button>
                    </div>
                </div>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                <span>{t.fileImport.templates}</span>
                <button type="button" onClick={() => void handleDownloadXlsxTemplate()} className="inline-flex items-center gap-1 underline hover:text-foreground">
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {t.fileImport.xlsxTemplate}
                </button>
                <button type="button" onClick={() => void handleDownloadCsvTemplate()} className="inline-flex items-center gap-1 underline hover:text-foreground">
                    <FileText className="h-3.5 w-3.5" />
                    {t.fileImport.csvTemplate}
                </button>
            </div>
        </div>
    );
}
