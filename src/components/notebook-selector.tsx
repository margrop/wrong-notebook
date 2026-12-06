"use client";

import { useEffect, useState } from "react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { BookOpen } from "lucide-react";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { formatNotebookDisplayName } from "@/lib/notebook-display";
import { Notebook } from "@/types/api";
import { useLanguage } from "@/contexts/LanguageContext";

interface NotebookSelectorProps {
    value?: string;
    onChange: (value: string) => void;
    className?: string;
    /** 提供「自动按学科归档」选项，选中的值为 auto */
    allowAuto?: boolean;
    autoLabel?: string;
}

export function NotebookSelector({ value, onChange, className, allowAuto = false, autoLabel }: NotebookSelectorProps) {
    const [notebooks, setNotebooks] = useState<Notebook[]>([]);
    const { t } = useLanguage();

    useEffect(() => {
        const fetchNotebooks = async () => {
            try {
                const data = await apiClient.get<Notebook[]>("/api/notebooks");
                setNotebooks(data);
            } catch (error) {
                frontendLogger.error('[NotebookSelector]', 'Failed to fetch notebooks', { error });
            }
        };

        fetchNotebooks();
    }, []);

    return (
        <Select value={value} onValueChange={onChange}>
            <SelectTrigger className={className}>
                <div className="flex min-w-0 items-center gap-2">
                    <BookOpen className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">
                        <SelectValue placeholder={t.notebooks?.selector?.placeholder || "Select Notebook"} />
                    </span>
                </div>
            </SelectTrigger>
            <SelectContent>
                {allowAuto && (
                    <SelectItem value="auto">{autoLabel || t.notebooks?.selector?.auto || "Auto by subject"}</SelectItem>
                )}
                {notebooks.length === 0 && !allowAuto ? (
                    <div className="p-2 text-sm text-muted-foreground text-center">
                        {t.notebooks?.selector?.empty || "No notebooks available"}
                    </div>
                ) : (
                    notebooks.map((notebook) => (
                        <SelectItem key={notebook.id} value={notebook.id}>
                            {formatNotebookDisplayName(notebook)}
                        </SelectItem>
                    ))
                )}
            </SelectContent>
        </Select>
    );
}
