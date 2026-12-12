"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, Loader2, Plus, Printer } from "lucide-react";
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
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";
import type { ExamPaperSummary, PaginatedResponse } from "@/types/api";

function parsePaperCount(value: string): number {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? Math.min(50, Math.max(1, parsed)) : 10;
}

export default function NotebookExamsPage() {
    const { notebook } = useNotebookWorkspace();
    const { timeZone } = useTimeZone();
    const { t, language } = useLanguage();
    const router = useRouter();

    const [data, setData] = useState<PaginatedResponse<ExamPaperSummary> | null>(null);
    const [page, setPage] = useState(1);
    const [showForm, setShowForm] = useState(false);
    const [reviewPaperOpen, setReviewPaperOpen] = useState(false);
    const [reviewPaperCount, setReviewPaperCount] = useState("10");
    const [creatingReviewPaper, setCreatingReviewPaper] = useState(false);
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

    const createDueReviewPaper = async () => {
        const count = parsePaperCount(reviewPaperCount);
        setCreatingReviewPaper(true);
        try {
            const res = await apiClient.post<{ id: string; skippedNoTextCount?: number }>("/api/review/paper", {
                count,
                subjectId: notebook.id,
                language,
            });
            setReviewPaperOpen(false);
            if (res.skippedNoTextCount && res.skippedNoTextCount > 0) {
                toast.info(t.review.paperSkippedNoText.replace("{count}", String(res.skippedNoTextCount)));
            }
            router.push(`/exams/${res.id}/print`);
        } catch (error) {
            if (error instanceof ApiError && error.message === "NO_PRINTABLE_DUE_ITEMS") {
                toast.error(t.review.paperNoPrintable);
            } else if (error instanceof ApiError && error.message === "NO_DUE_ITEMS") {
                toast.info(t.review.empty);
            } else {
                toast.error(t.review.paperCreateFailed);
            }
            frontendLogger.error("[NotebookExams]", "Failed to create review paper", { error, subjectId: notebook.id });
        } finally {
            setCreatingReviewPaper(false);
        }
    };

    const difficultyLabels = t.practice.difficulty as Record<string, string>;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
                <p className="text-sm text-muted-foreground">{t.notebooks.study.examsDesc}</p>
                <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => setReviewPaperOpen(true)}>
                        <Printer className="mr-1.5 h-4 w-4" />
                        {t.review.paperStart}
                    </Button>
                    <Button size="sm" onClick={() => setShowForm(true)} aria-label={t.exam.create}>
                        <Plus className="mr-1.5 h-4 w-4" />
                        {t.exam.create}
                    </Button>
                </div>
            </div>

            <ExamCreateDrawer open={showForm} onOpenChange={setShowForm} fixedSubjectId={notebook.id} />

            <Dialog open={reviewPaperOpen} onOpenChange={(open) => { if (!open && !creatingReviewPaper) setReviewPaperOpen(false); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{t.review.paperPickTitle}</DialogTitle>
                        <DialogDescription>{t.review.paperPickDesc}</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="notebook-paper-count">{t.review.sessionPickCount}</Label>
                        <Input
                            id="notebook-paper-count"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={50}
                            value={reviewPaperCount}
                            disabled={creatingReviewPaper}
                            onChange={(event) => setReviewPaperCount(event.target.value)}
                        />
                    </div>
                    <DialogFooter>
                        <Button variant="outline" disabled={creatingReviewPaper} onClick={() => setReviewPaperOpen(false)}>
                            {t.review.sessionPickCancel}
                        </Button>
                        <Button disabled={creatingReviewPaper} onClick={() => void createDueReviewPaper()}>
                            {creatingReviewPaper && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                            {creatingReviewPaper ? t.review.paperCreating : t.review.paperPickSubmit}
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
                            <Link key={paper.id} href={`/exams/${paper.id}`}>
                                <Card className="h-full rounded-2xl transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md">
                                    <CardContent className="space-y-2 pt-4">
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="flex items-center gap-2 font-medium">
                                                <FileText className="h-4 w-4 shrink-0 text-primary" />
                                                {paper.title}
                                            </span>
                                            <ExamStatusBadge status={paper.status} gradedCount={paper.gradedCount} totalCount={paper.readyCount} />
                                        </div>
                                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                            <span>{formatDateTime(paper.createdAt, "yyyy-MM-dd HH:mm", timeZone)}</span>
                                            <span>{t.exam.questionCount.replace("{count}", String(paper.questionCount))}</span>
                                            <span>{t.exam.scopes[paper.scope]}</span>
                                            {(paper.originalCount ?? 0) > 0 && (paper.generateCount ?? 0) > 0 ? (
                                                <Badge variant="secondary">
                                                    {t.exam.modeMixedSummary
                                                        .replace("{original}", String(paper.originalCount))
                                                        .replace("{generate}", String(paper.generateCount))}
                                                </Badge>
                                            ) : (paper.originalCount ?? 0) > 0 || paper.mode === "original" ? (
                                                <Badge variant="secondary">{t.exam.modes.original}</Badge>
                                            ) : (
                                                <span>{difficultyLabels[paper.difficulty] || paper.difficulty}</span>
                                            )}
                                            {paper.readyCount > 0 && (
                                                <span>
                                                    {t.exam.gradedProgress
                                                        .replace("{graded}", String(paper.gradedCount))
                                                        .replace("{total}", String(paper.readyCount))}
                                                </span>
                                            )}
                                        </div>
                                    </CardContent>
                                </Card>
                            </Link>
                        ))}
                    </div>
                )}
            </section>

            {data && (
                <Pagination
                    page={page}
                    totalPages={data.totalPages}
                    total={data.total}
                    pageSize={data.pageSize}
                    onPageChange={setPage}
                />
            )}
        </div>
    );
}
