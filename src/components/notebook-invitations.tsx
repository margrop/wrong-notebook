"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLanguage } from "@/contexts/LanguageContext";
import type { NotebookInvitation } from "@/types/api";

interface NotebookInvitationsProps {
    invitations: NotebookInvitation[];
    /** 接受或拒绝邀请；失败时由调用方提示 */
    onRespond: (shareId: string, action: "accept" | "decline") => Promise<void>;
}

/** 错题本首页的共享邀请：成员接受后错题本出现在列表中 */
export function NotebookInvitations({ invitations, onRespond }: NotebookInvitationsProps) {
    const { t } = useLanguage();
    const [pendingId, setPendingId] = useState<string | null>(null);
    if (invitations.length === 0) return null;

    const respond = async (shareId: string, action: "accept" | "decline") => {
        setPendingId(shareId);
        try {
            await onRespond(shareId, action);
        } finally {
            setPendingId(null);
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle className="text-base">
                    {t.notebooks.sharing.invitations}
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                        {t.notebooks.sharing.invitationCount.replace("{count}", String(invitations.length))}
                    </span>
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
                {invitations.map((invitation) => (
                    <div key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                        <div className="min-w-0">
                            <p className="truncate font-medium">{invitation.notebook.name}</p>
                            <p className="text-sm text-muted-foreground">
                                {t.notebooks.sharing.sharedBy.replace("{name}", invitation.notebook.ownerName || invitation.invitedByName || "")}
                                {" · "}
                                {invitation.role === "edit" ? t.notebooks.sharing.roleEdit : t.notebooks.sharing.roleRead}
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={pendingId === invitation.id}
                                onClick={() => void respond(invitation.id, "decline")}
                            >
                                <X className="h-4 w-4" />
                                {t.notebooks.sharing.decline}
                            </Button>
                            <Button
                                size="sm"
                                disabled={pendingId === invitation.id}
                                onClick={() => void respond(invitation.id, "accept")}
                            >
                                <Check className="h-4 w-4" />
                                {t.notebooks.sharing.accept}
                            </Button>
                        </div>
                    </div>
                ))}
            </CardContent>
        </Card>
    );
}
