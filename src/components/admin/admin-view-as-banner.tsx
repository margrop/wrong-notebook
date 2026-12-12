"use client";

import { Eye, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAccountViewAs, type ViewAsDelegation } from "@/contexts/AdminViewAsContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "@/lib/feedback";

/** 管理员查看他人数据时的全局提示条；只读会话级状态，退出后恢复管理员本人视角 */
export function AdminViewAsBanner({ delegation }: { delegation?: ViewAsDelegation }) {
    const { t } = useLanguage();
    const { viewingAs, exitViewingAs, exiting } = useAccountViewAs(delegation);

    if (!viewingAs) return null;

    return (
        <div className="flex items-center gap-2 border-b border-amber-300/60 bg-amber-50 px-4 py-2 text-sm text-amber-900 print:hidden dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
            <Eye className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words">
                {(t.admin?.viewAs?.banner || "Viewing as {name}; all changes are recorded under this account.").replace("{name}", viewingAs.name || viewingAs.email)}
            </span>
            <Button variant="ghost" size="sm" className="h-7 shrink-0 px-2 text-amber-900 hover:bg-amber-100 dark:text-amber-200 dark:hover:bg-amber-900/40" onClick={() => { void exitViewingAs().catch(() => toast.error(t.common?.error || "Error")); }} disabled={exiting}>
                <X className="mr-1 h-3.5 w-3.5" />
                {delegation?.returnLabel || t.admin?.viewAs?.exit || "Exit"}
            </Button>
        </div>
    );
}
