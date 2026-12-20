"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileCheck, FileText, Loader2, Plus, Printer, Sparkles } from "lucide-react";
import { ExamCreateDrawer } from "@/components/exam/exam-create-drawer";
import { ExamStatusBadge } from "@/components/exam/exam-status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageLoading } from "@/components/ui/page-loading";
import { Pagination } from "@/components/ui/pagination";
import { useLanguage } from "@/contexts/LanguageContext";
import { useNotebookWorkspace } from "@/contexts/NotebookWorkspaceContext";
import { useTimeZone } from "@/contexts/TimeZoneContext";
import { apiClient, ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/date-time";
import { buildExamDetailHref, buildExamPrintHref } from "@/lib/exam/exam-navigation";
import { getApiErrorMessage } from "@/lib/error-message";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import type { ExamPaperSummary, PaginatedResponse } from "@/types/api";

function parsePaperCount(value: string): number {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? Math.min(50, Math.max(1, parsed)) : 10;
}

type QuickTemplateId = "due" | "unmastered" | "wrong";

function buildQuickExamTitle(notebookName: string, templateTitle: string, timestamp: string): string {
    const suffix = ` (${timestamp})`;
    const prefix = `${notebookName} · ${templateTitle}`;
    const maxPrefixLen = Math.max(1, 100 - suffix.length);
    return `${prefix.slice(0, maxPrefixLen)}${suffix}`;
}

export default function NotebookExamsPage() {
    const { notebook } = useNotebookWorkspace();
    const { timeZone } = useTimeZone();
    const { t, language } = useLanguage();
    const router = useRouter();

    const [data, setData] = useState<PaginatedResponse<ExamPaperSummary> | null>(null);
    const [page, setPage] = useState(1);
    const [showForm, setShowForm] = useState(false);
    const [activeTemplate, setActiveTemplate] = useState<QuickTemplateId | null>(null);
    const [quickCount, setQuickCount] = useState("10");
    const [quickTitle, setQuickTitle] = useState("");
    const [creatingQuick, setCreatingQuick] = useState(false);
    const papers = data?.items ?? null;

    useEffect(() => {
        const params = new URLSearchParams({
            page: String(page),
            subjectId: notebook.id,
        });
        apiClient.get<PaginatedResponse<ExamPaperSummary>>(`/api/exams?${params.toString()}`)
            .then((response) => setData(response))
            .catch(() => setData({ items: [], total: 0, page, pageSize: 50, totalPages: 0 }));
    }, [page, notebook.id]);

    const templateMeta: Record<QuickTemplateId, { title: string; desc: string }> = {
        due: {
            title: t.notebooks.examTemplates.dueTitle,
            desc: t.notebooks.examTemplates.dueDesc,
        },
        unmastered: {
            title: t.notebooks.examTemplates.unmasteredTitle,
            desc: t.notebooks.examTemplates.unmasteredDesc,
        },
        wrong: {
            title: t.notebooks.examTemplates.wrongTitle,
            desc: t.notebooks.examTemplates.wrongDesc,
        },
    };

    const openQuickDialog = (template: QuickTemplateId) => {
        if (creatingQuick) return;
        const timestamp = formatDateTime(new Date(), "yyyy-MM-dd HH:mm", timeZone);
        setQuickCount("10");
        setQuickTitle(buildQuickExamTitle(notebook.name, templateMeta[template].title, timestamp));
        setActiveTemplate(template);
    };

    const submitQuickTemplate = async () => {
        if (!activeTemplate || creatingQuick) return;
        const count = parsePaperCount(quickCount);
        const fallbackTimestamp = formatDateTime(new Date(), "yyyy-MM-dd HH:mm", timeZone);
        const finalTitle = quickTitle.trim() || buildQuickExamTitle(notebook.name, templateMeta[activeTemplate].title, fallbackTimestamp);
        const examsHomeHref = `/notebooks/${notebook.id}/exams`;

        setCreatingQuick(true);
        try {
            if (activeTemplate === "due") {
                const res = await apiClient.post<{ id: string; skippedNoTextCount?: number }>("/api/review/paper", {
                    count,
                    subjectId: notebook.id,
                    title: finalTitle,
                    language,
                });
                setActiveTemplate(null);
                if (res.skippedNoTextCount && res.skippedNoTextCount > 0) {
                    toast.info(t.review.paperSkippedNoText.replace("{count}", String(res.skippedNoTextCount)));
                }
                router.push(buildExamPrintHref(res.id, examsHomeHref));
                return;
            }

            const payload = activeTemplate === "unmastered"
                ? {
                    subjectIds: [notebook.id],
                    scope: "unmastered",
                    mode: "original",
                    count,
                    pickRule: "least_practiced",
                    balanceByTag: true,
                    title: finalTitle,
                    language,
                }
                : {
                    subjectIds: [notebook.id],
                    scope: "unmastered",
                    mode: "generate",
                    count,
                    lastResult: "wrong",
                    pickRule: "least_practiced",
                    difficulty: "medium",
                    balanceByTag: true,
                    title: finalTitle,
                    language,
                };
            const res = await apiClient.post<{ id: string }>("/api/exams", payload);
            setActiveTemplate(null);
            router.push(buildExamDetailHref(res.id, examsHomeHref));
        } catch (error) {
            if (activeTemplate === "due") {
                if (error instanceof ApiError && error.message === "NO_PRINTABLE_DUE_ITEMS") {
                    toast.error(t.review.paperNoPrintable);
                } else if (error instanceof ApiError && error.message === "NO_DUE_ITEMS") {
                    toast.info(t.review.empty);
                } else {
                    toast.error(t.review.paperCreateFailed);
                }
                frontendLogger.error("[NotebookExams]", "Failed to create review paper", { error, subjectId: notebook.id });
            } else {
                if (error instanceof ApiError && error.status === 400) {
                    toast.info(t.notebooks.examTemplates.noMatchingItems);
                } else {
                    toast.error(getApiErrorMessage(error) || t.notebooks.examTemplates.createFailed);
                }
                frontendLogger.error("[NotebookExams]", "Failed to create quick template exam", { error, template: activeTemplate, subjectId: notebook.id });
            }
        } finally {
            setCreatingQuick(false);
        }
    };

    const difficultyLabels = t.practice.difficulty as Record<string, string>;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
                <p className="text-sm text-muted-foreground">{t.notebooks.study.examsDesc}</p>
                <Button size="sm" onClick={() => setShowForm(true)} aria-label={t.exam.create}>
                    <Plus className="mr-1.5 h-4 w-4" />
                    {t.exam.create}
                </Button>
            </div>

            {/* 常用一键快捷组卷模板：覆盖家长最高频的三种打印/测验场景 */}
            <section className="space-y-3">
                <h2 className="text-sm font-semibold text-muted-foreground">{t.notebooks.examTemplates.title}</h2>
                <div className="grid gap-3 md:grid-cols-3">
                    <button
                        type="button"
                        disabled={creatingQuick}
                        onClick={() => openQuickDialog("due")}
                        className="flex items-start gap-3 rounded-2xl border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm disabled:pointer-events-none disabled:opacity-60"
                    >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
                            {creatingQuick && activeTemplate === "due" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Printer className="h-5 w-5" />}
                        </span>
                        <span className="min-w-0 space-y-1">
                            <span className="block text-sm font-semibold text-foreground">{t.notebooks.examTemplates.dueTitle}</span>
                            <span className="block text-xs text-muted-foreground">{t.notebooks.examTemplates.dueDesc}</span>
                        </span>
                    </button>

                    <button
                        type="button"
                        disabled={creatingQuick}
                        onClick={() => openQuickDialog("unmastered")}
                        className="flex items-start gap-3 rounded-2xl border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm disabled:pointer-events-none disabled:opacity-60"
                    >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-300">
                            {creatingQuick && activeTemplate === "unmastered" ? <Loader2 className="h-5 w-5 animate-spin" /> : <FileCheck className="h-5 w-5" />}
                        </span>
                        <span className="min-w-0 space-y-1">
                            <span className="block text-sm font-semibold text-foreground">{t.notebooks.examTemplates.unmasteredTitle}</span>
                            <span className="block text-xs text-muted-foreground">{t.notebooks.examTemplates.unmasteredDesc}</span>
                        </span>
                    </button>

                    <button
                        type="button"
                        disabled={creatingQuick}
                        onClick={() => openQuickDialog("wrong")}
                        className="flex items-start gap-3 rounded-2xl border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm disabled:pointer-events-none disabled:opacity-60"
                    >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
                            {creatingQuick && activeTemplate === "wrong" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}
                        </span>
                        <span className="min-w-0 space-y-1">
                            <span className="block text-sm font-semibold text-foreground">{t.notebooks.examTemplates.wrongTitle}</span>
                            <span className="block text-xs text-muted-foreground">{t.notebooks.examTemplates.wrongDesc}</span>
                        </span>
                    </button>
                </div>
            </section>

            <ExamCreateDrawer open={showForm} onOpenChange={setShowForm} fixedSubjectId={notebook.id} fixedSubjectStage={notebook.stage} />

            <Dialog open={activeTemplate !== null} onOpenChange={(open) => { if (!open && !creatingQuick) setActiveTemplate(null); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{activeTemplate ? templateMeta[activeTemplate].title : t.review.paperPickTitle}</DialogTitle>
                        <DialogDescription>{activeTemplate ? templateMeta[activeTemplate].desc : t.review.paperPickDesc}</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="quick-exam-title">{t.exam.titleLabel}</Label>
                            <Input
                                id="quick-exam-title"
                                value={quickTitle}
                                maxLength={100}
                                disabled={creatingQuick}
                                placeholder={t.exam.titlePlaceholder}
                                onChange={(event) => setQuickTitle(event.target.value)}
                                data-testid="quick-exam-title-input"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="notebook-paper-count">{t.review.sessionPickCount}</Label>
                            <Input
                                id="notebook-paper-count"
                                type="number"
                                inputMode="numeric"
                                min={1}
                                max={50}
                                value={quickCount}
                                disabled={creatingQuick}
                                onChange={(event) => setQuickCount(event.target.value)}
                                data-testid="quick-exam-count-input"
                            />
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" disabled={creatingQuick} onClick={() => setActiveTemplate(null)}>
                            {t.review.sessionPickCancel}
                        </Button>
                        <Button disabled={creatingQuick} onClick={() => void submitQuickTemplate()} data-testid="quick-exam-submit">
                            {creatingQuick && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                            {creatingQuick ? t.review.paperCreating : t.review.paperPickSubmit}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <section className="space-y-3">
                <h2 className="text-lg font-semibold">{t.exam.list}</h2>
                {papers === null ? (
                    <PageLoading />
                ) : papers.length === 0 ? (
                    <EmptyState icon={FileText} title={t.exam.empty} className="py-10" />
                ) : (
                    <div className="grid gap-3 md:grid-cols-2">
                        {papers.map((paper) => (
                            <Link key={paper.id} href={buildExamDetailHref(paper.id, `/notebooks/${notebook.id}/exams`)}>
                                <Card className="h-full rounded-2xl transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md">
                                    <CardContent className="space-y-2 pt-4">
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="flex items-center gap-2 font-medium">
                                                <FileText className="h-4 w-4 shrink-0 text-primary" />
                                                {paper.title}
                                            </span>
                                            <ExamStatusBadge status={paper.status} gradedCount={paper.gradedCount} totalCount={paper.readyCount} />
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                            <span>{t.exam.progress.replace("{ready}", String(paper.readyCount)).replace("{total}", String(paper.questionCount))}</span>
                                            {paper.readyCount > 0 && (
                                                <span>{t.exam.gradedProgress.replace("{graded}", String(paper.gradedCount)).replace("{total}", String(paper.readyCount))}</span>
                                            )}
                                            <Badge variant="outline" className="text-xs">
                                                {paper.mode === "original" ? t.exam.modes.original : (difficultyLabels[paper.difficulty] || paper.difficulty)}
                                            </Badge>
                                            <span>{formatDateTime(paper.createdAt, "yyyy-MM-dd HH:mm", timeZone)}</span>
                                        </div>
                                    </CardContent>
                                </Card>
                            </Link>
                        ))}
                    </div>
                )}
            </section>

            {data && (
                <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPageChange={setPage} />
            )}
        </div>
    );
}
