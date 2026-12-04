"use client";

import { useState } from "react";
import { LogOut, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import { confirmDialog, toast } from "@/lib/feedback";
import type { Notebook, NotebookShareEntry } from "@/types/api";

interface NotebookMembersDialogProps {
    notebook: Notebook;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** 成员或角色变化后刷新错题本详情与列表 */
    onChanged: () => Promise<void>;
    /** 共享成员退出后回到错题本列表 */
    onLeft: () => void;
}

/** 共享成员管理弹窗：所有者邀请/改角色/移除，成员可退出共享 */
export function NotebookMembersDialog({ notebook, open, onOpenChange, onChanged, onLeft }: NotebookMembersDialogProps) {
    const { t } = useLanguage();
    const [email, setEmail] = useState("");
    const [role, setRole] = useState<"read" | "edit">("read");
    const [inviting, setInviting] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [leaving, setLeaving] = useState(false);

    const sharing = t.notebooks.sharing;
    const isOwner = notebook.role === "owner";
    const roleLabel = notebook.role === "edit" ? sharing.editable : sharing.readOnly;

    const invite = async () => {
        if (!email.trim()) return;
        setInviting(true);
        try {
            await apiClient.post(`/api/notebooks/${notebook.id}/shares`, { email: email.trim(), role });
            setEmail("");
            toast.success(sharing.inviteSuccess);
            await onChanged();
        } catch (error) {
            toast.error(getApiErrorMessage(error) || sharing.inviteFailed);
        } finally {
            setInviting(false);
        }
    };

    const updateRole = async (share: NotebookShareEntry, nextRole: "read" | "edit") => {
        setBusyId(share.id);
        try {
            await apiClient.patch(`/api/notebooks/${notebook.id}/shares`, { shareId: share.id, role: nextRole });
            toast.success(sharing.roleUpdated);
            await onChanged();
        } catch (error) {
            toast.error(getApiErrorMessage(error) || sharing.updateFailed);
        } finally {
            setBusyId(null);
        }
    };

    const remove = async (share: NotebookShareEntry) => {
        if (!(await confirmDialog(sharing.removeConfirm, { destructive: true }))) return;
        setBusyId(share.id);
        try {
            await apiClient.delete(`/api/notebooks/${notebook.id}/shares?shareId=${encodeURIComponent(share.id)}`);
            toast.success(sharing.removeSuccess);
            await onChanged();
        } catch (error) {
            toast.error(getApiErrorMessage(error) || sharing.removeFailed);
        } finally {
            setBusyId(null);
        }
    };

    const leave = async () => {
        if (!notebook.shareId || leaving) return;
        if (!(await confirmDialog(sharing.leaveConfirm, { destructive: true }))) return;
        setLeaving(true);
        try {
            await apiClient.delete(`/api/notebooks/${notebook.id}/shares?shareId=${encodeURIComponent(notebook.shareId)}`);
            toast.success(sharing.removeSuccess);
            onLeft();
        } catch (error) {
            toast.error(getApiErrorMessage(error) || sharing.removeFailed);
        } finally {
            setLeaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>{sharing.members}</DialogTitle>
                </DialogHeader>
                <div className="space-y-4">
                    {!isOwner && (
                        <div className="space-y-3">
                            <p className="text-sm text-muted-foreground">
                                {sharing.sharedBy.replace("{name}", notebook.ownerName || "")} · {roleLabel}
                            </p>
                            {notebook.role === "read" && (
                                <p className="text-xs text-muted-foreground">{sharing.readOnlyHint}</p>
                            )}
                            <Button variant="outline" size="sm" onClick={() => void leave()} disabled={leaving}>
                                <LogOut className="h-4 w-4" />
                                {sharing.leave}
                            </Button>
                        </div>
                    )}

                    {isOwner && (
                        <form
                            className="flex flex-wrap items-end gap-2"
                            onSubmit={(event) => {
                                event.preventDefault();
                                void invite();
                            }}
                        >
                            <div className="min-w-0 flex-1">
                                <label htmlFor="share-email" className="text-sm font-medium">{sharing.inviteEmail}</label>
                                <Input
                                    id="share-email"
                                    type="email"
                                    value={email}
                                    onChange={(event) => setEmail(event.target.value)}
                                    placeholder={sharing.invitePlaceholder}
                                    disabled={inviting}
                                />
                            </div>
                            <div>
                                <label htmlFor="share-role" className="text-sm font-medium">{sharing.inviteRole}</label>
                                <select
                                    id="share-role"
                                    value={role}
                                    onChange={(event) => setRole(event.target.value as "read" | "edit")}
                                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-base md:text-sm"
                                    disabled={inviting}
                                >
                                    <option value="read">{sharing.roleRead}</option>
                                    <option value="edit">{sharing.roleEdit}</option>
                                </select>
                            </div>
                            <Button type="submit" size="sm" disabled={inviting || !email.trim()}>
                                <UserPlus className="h-4 w-4" />
                                {inviting ? sharing.inviting : sharing.inviteAction}
                            </Button>
                        </form>
                    )}

                    {isOwner && (
                        <div className="space-y-2">
                            {(notebook.shares ?? []).length === 0 ? (
                                <p className="text-sm text-muted-foreground">{sharing.memberEmpty}</p>
                            ) : (
                                (notebook.shares ?? []).map((share) => (
                                    <div key={share.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2">
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-medium">{share.memberName}</p>
                                            <p className="text-xs text-muted-foreground">
                                                {share.status === "active" ? sharing.active : sharing.pending}
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <select
                                                value={share.role}
                                                onChange={(event) => void updateRole(share, event.target.value as "read" | "edit")}
                                                className="h-8 rounded-md border border-input bg-background px-2 text-base md:text-sm"
                                                disabled={busyId === share.id || share.status !== "active"}
                                                aria-label={sharing.inviteRole}
                                            >
                                                <option value="read">{sharing.roleRead}</option>
                                                <option value="edit">{sharing.roleEdit}</option>
                                            </select>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="text-muted-foreground hover:text-destructive"
                                                onClick={() => void remove(share)}
                                                disabled={busyId === share.id}
                                                aria-label={sharing.remove}
                                            >
                                                <Trash2 className="h-4 w-4" />
                                            </Button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
