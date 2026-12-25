"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { BookOpen, FileText, MoreHorizontal, Pencil, Plus, Sparkles, Trash2, Users } from "lucide-react";
import { NotebookMembersDialog } from "@/components/notebook-members-dialog";
import { NotebookScopeLabel } from "@/components/notebook-scope-label";
import { RenameNotebookDialog } from "@/components/rename-notebook-dialog";
import { RetagNotebookButton } from "@/components/retag-notebook-button";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/ui/page-header";
import { PageLoading } from "@/components/ui/page-loading";
import { useLanguage } from "@/contexts/LanguageContext";
import { useMobileHeaderSlot } from "@/contexts/MobileHeaderContext";
import { NotebookWorkspaceProvider } from "@/contexts/NotebookWorkspaceContext";
import { apiClient } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import { confirmDialog, toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import { useMobileViewport } from "@/lib/hooks/use-mobile-viewport";
import { useStudentSimpleMode } from "@/lib/hooks/use-student-simple-mode";
import { usePageTitle } from "@/lib/page-title";
import { cn } from "@/lib/utils";
import type { Notebook } from "@/types/api";

export default function NotebookWorkspaceLayout({ children }: { children: React.ReactNode }) {
    const params = useParams();
    const pathname = usePathname() || "";
    const router = useRouter();
    const { data: session } = useSession();
    const isAdmin = session?.user?.role === "admin";
    const { isSimpleMode } = useStudentSimpleMode();
    const isMobile = useMobileViewport();
    const { slot: mobileHeaderSlot } = useMobileHeaderSlot();
    const { t } = useLanguage();
    const notebookId = params.id as string;

    // 录题页（/notebooks/[id]/add）保持独立全屏流程，不套用三 Tab 外壳
    const isAddPage = pathname === `/notebooks/${notebookId}/add`;

    const [notebook, setNotebook] = useState<Notebook | null>(null);
    const [loading, setLoading] = useState(!isAddPage);
    const [renameDialogOpen, setRenameDialogOpen] = useState(false);
    const [membersDialogOpen, setMembersDialogOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [listVersion, setListVersion] = useState(0);

    usePageTitle(t.notebooks.title, notebook?.name);

    const notFoundMsgRef = useRef(t.notebooks?.notFound || "Notebook not found");
    useEffect(() => {
        notFoundMsgRef.current = t.notebooks?.notFound || "Notebook not found";
    }, [t.notebooks?.notFound]);

    const fetchNotebook = useCallback(async (id: string) => {
        try {
            const data = await apiClient.get<Notebook>(`/api/notebooks/${id}`);
            setNotebook(data);
        } catch (error) {
            frontendLogger.error("[NotebookDetail]", "Failed to fetch notebook", { error });
            toast.error(notFoundMsgRef.current);
            router.push("/notebooks");
        } finally {
            setLoading(false);
        }
    }, [router]);

    useEffect(() => {
        if (isAddPage || !notebookId) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 进入错题本或切换 ID 时加载元数据
        void fetchNotebook(notebookId);
    }, [isAddPage, notebookId, fetchNotebook]);

    if (isAddPage) {
        return <>{children}</>;
    }

    const handleRename = async (name: string) => {
        if (!notebook) return;
        const updated = await apiClient.put<Notebook>(`/api/notebooks/${notebook.id}`, { name });
        setNotebook(updated);
    };

    const handleDelete = async () => {
        if (!notebook || deleting) return;
        setDeleting(true);
        try {
            const latest = await apiClient.get<Notebook>(`/api/notebooks/${notebook.id}`);
            if ((latest._count?.errorItems || 0) > 0) {
                toast.warning(t.notebooks?.deleteNotEmpty || "Please clear all items in this notebook first.");
                return;
            }
            if (!(await confirmDialog((t.notebooks?.deleteConfirm || "Are you sure?").replace("{name}", notebook.name), { destructive: true }))) return;
            await apiClient.delete(`/api/notebooks/${notebook.id}`);
            router.replace("/notebooks");
        } catch (error) {
            frontendLogger.error("[NotebookDetail]", "Failed to delete notebook", { error });
            toast.error(getApiErrorMessage(error) || t.notebooks?.deleteError || "Failed to delete");
        } finally {
            setDeleting(false);
        }
    };

    if (loading) {
        return <PageLoading label={t.common.loading} />;
    }

    if (!notebook) return null;

    const role = notebook.role ?? "owner";
    const isOwner = role === "owner";
    const canWrite = role === "owner" || role === "edit";
    const canDelete = isOwner || isAdmin;
    const shareCount = (notebook.shares ?? []).length;
    const showMembersAction = !isSimpleMode;
    const showRetagAction = canWrite && !isSimpleMode;
    const hasMoreActions = isOwner || showMembersAction || showRetagAction || canDelete;
    const hasMobileMoreActions = canWrite || hasMoreActions;
    const hasSecondaryActions = isOwner || showMembersAction || showRetagAction;

    const baseHref = `/notebooks/${notebook.id}`;
    const tabs = [
        {
            key: "list",
            href: baseHref,
            label: t.notebooks.tabs.list,
            icon: BookOpen,
            active: pathname === baseHref,
        },
        {
            key: "study",
            href: `${baseHref}/study`,
            label: t.notebooks.tabs.study,
            icon: Sparkles,
            active: pathname.startsWith(`${baseHref}/study`),
        },
        {
            key: "exams",
            href: `${baseHref}/exams`,
            label: t.notebooks.tabs.exams,
            icon: FileText,
            active: pathname.startsWith(`${baseHref}/exams`),
        },
    ];

    const renderMoreMenu = (includeAddAction: boolean) => (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant={includeAddAction ? "ghost" : "outline"}
                    size={includeAddAction ? "icon" : "sm"}
                    className={includeAddAction ? "h-8 w-8 shrink-0 rounded-full text-foreground" : undefined}
                    aria-label={t.notebook.moreActions}
                    data-testid="notebook-header-more"
                >
                    <MoreHorizontal className="h-4 w-4" />
                    <span className="sr-only">{t.notebook.moreActions}</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
                {includeAddAction && canWrite && (
                    <>
                        <DropdownMenuItem onClick={() => router.push(`/notebooks/${notebook.id}/add`)}>
                            <Plus className="mr-2 h-4 w-4" />
                            <span>{t.notebooks?.addError || "Add Error"}</span>
                        </DropdownMenuItem>
                        {(hasSecondaryActions || canDelete) && <DropdownMenuSeparator />}
                    </>
                )}
                {isOwner && (
                    <DropdownMenuItem onClick={() => setRenameDialogOpen(true)}>
                        <Pencil className="mr-2 h-4 w-4" />
                        <span>{t.notebooks?.rename || "Rename"}</span>
                    </DropdownMenuItem>
                )}
                {showMembersAction && (
                    <DropdownMenuItem onClick={() => setMembersDialogOpen(true)}>
                        <Users className="mr-2 h-4 w-4" />
                        <span>
                            {shareCount > 0
                                ? t.notebooks.sharing.manageWithCount.replace("{count}", String(shareCount))
                                : t.notebooks.sharing.manage}
                        </span>
                    </DropdownMenuItem>
                )}
                {showRetagAction && (
                    <RetagNotebookButton notebookId={notebook.id} onFinished={() => setListVersion((v) => v + 1)} asMenuItem />
                )}
                {canDelete && (
                    <>
                        {hasSecondaryActions && <DropdownMenuSeparator />}
                        <DropdownMenuItem
                            onClick={handleDelete}
                            disabled={deleting}
                            className="text-destructive focus:text-destructive"
                        >
                            <Trash2 className="mr-2 h-4 w-4" />
                            <span>{t.common.delete}</span>
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );

    // 手机端：将返回、当前错题本名称（空间不足时至少保留前 2 字）与合并「添加错题」后的「更多」按钮放入顶部导航栏
    const mobileTopBarContent = (
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1" data-testid="mobile-notebook-header">
            <BackButton
                fallbackUrl="/notebooks"
                className="h-8 w-8 shrink-0 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            />
            <h1
                className="min-w-[2.5em] max-w-full flex-1 truncate text-sm font-semibold tracking-tight text-foreground"
                title={notebook.name}
                data-testid="mobile-notebook-title"
            >
                {notebook.name}
            </h1>
            {hasMobileMoreActions && renderMoreMenu(true)}
        </div>
    );

    return (
        <NotebookWorkspaceProvider
            value={{
                notebook,
                listVersion,
                refreshNotebook: () => fetchNotebook(notebook.id),
            }}
        >
            {isMobile && mobileHeaderSlot && createPortal(mobileTopBarContent, mobileHeaderSlot)}
            <main className="mx-auto min-h-screen max-w-6xl px-4 py-3 md:px-8 md:py-8">
                <div className="space-y-3 md:space-y-5">
                    {isMobile ? (
                        !mobileHeaderSlot && mobileTopBarContent
                    ) : (
                        <PageHeader
                            backHref="/notebooks"
                            title={notebook.name}
                            description={
                                <>
                                    <NotebookScopeLabel notebook={notebook} />
                                    {" · "}
                                    <span>{(t.notebooks?.totalErrors || "Total {count} errors").replace("{count}", (notebook._count?.errorItems || 0).toString())}</span>
                                    {!isOwner && (
                                        <>
                                            {" · "}
                                            {t.notebooks.sharing.sharedBy.replace("{name}", notebook.ownerName || "")}
                                            {" · "}
                                            {role === "edit" ? t.notebooks.sharing.editable : t.notebooks.sharing.readOnly}
                                        </>
                                    )}
                                </>
                            }
                            actions={
                                <>
                                    {canWrite && (
                                        <Link href={`/notebooks/${notebook.id}/add`}>
                                            <Button size="sm" aria-label={t.notebooks?.addError || "Add Error"}>
                                                <Plus className="h-4 w-4" />
                                                <span className="hidden sm:inline">{t.notebooks?.addError || "Add Error"}</span>
                                            </Button>
                                        </Link>
                                    )}
                                    {hasMoreActions && renderMoreMenu(false)}
                                </>
                            }
                        />
                    )}

                    {/* 错题本内三级收敛工作台：错题列表 / 在线巩固 / 组卷打印 */}
                    <nav
                        aria-label={t.notebooks.tabs.navLabel}
                        className="grid grid-cols-3 gap-1 rounded-xl border bg-muted/40 p-1 sm:inline-grid sm:w-auto"
                    >
                        {tabs.map((tab) => {
                            const Icon = tab.icon;
                            return (
                                <Link
                                    key={tab.key}
                                    href={tab.href}
                                    aria-current={tab.active ? "page" : undefined}
                                    className={cn(
                                        "flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm",
                                        tab.active
                                            ? "bg-background text-foreground shadow-sm"
                                            : "text-muted-foreground hover:text-foreground",
                                    )}
                                >
                                    <Icon className="h-4 w-4 shrink-0" />
                                    <span className="truncate">{tab.label}</span>
                                </Link>
                            );
                        })}
                    </nav>

                    {children}

                    {isOwner && (
                        <RenameNotebookDialog
                            open={renameDialogOpen}
                            onOpenChange={setRenameDialogOpen}
                            currentName={notebook.name}
                            onRename={handleRename}
                        />
                    )}

                    <NotebookMembersDialog
                        notebook={notebook}
                        open={membersDialogOpen}
                        onOpenChange={setMembersDialogOpen}
                        onChanged={() => fetchNotebook(notebook.id)}
                        onLeft={() => router.replace("/notebooks")}
                    />
                </div>
            </main>
        </NotebookWorkspaceProvider>
    );
}
