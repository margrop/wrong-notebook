"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ScanText } from "lucide-react";
import { CorrectionEditor } from "@/components/correction-editor";
import { ImportTaskCard } from "@/components/import-tasks/import-task-card";
import { ReviewFigureTools } from "@/components/import-tasks/review-figure-tools";
import { QuestionSaveError } from "@/components/question-save-error";
import { ReviewQueueNav } from "@/components/review-queue-nav";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PageLoading } from "@/components/ui/page-loading";
import { useLanguage } from "@/contexts/LanguageContext";
import type { ReviewedQuestion } from "@/lib/hooks/use-question-import";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { confirmImportTask, fetchImportTask } from "@/lib/import/import-task-client";
import {
    getReviewQueuePosition,
    readReviewQueue,
    removeFromReviewQueue,
    syncQueuePositionAnchor,
} from "@/lib/navigation/review-queue";
import type { ReviewQueuePosition } from "@/lib/navigation/review-queue";
import { usePageTitle } from "@/lib/page-title";
import { useImportTaskActions } from "@/lib/hooks/use-import-task-actions";
import { useImportTask } from "@/lib/hooks/use-import-tasks";
import { useNow } from "@/lib/hooks/use-now";
import { useQuestionSaver } from "@/lib/hooks/use-question-saver";
import type { Notebook } from "@/types/api";

/** 单个识别任务：待校对时显示校对页，其余状态显示进度与可用操作。刷新或换设备打开都取回同一结果。 */
export default function ImportTaskPage() {
    const params = useParams();
    const router = useRouter();
    const id = params.id as string;
    const { t } = useLanguage();
    usePageTitle(t.importTasks.title);
    const { task, notFound, refresh } = useImportTask(id);
    const actions = useImportTaskActions(refresh);
    const saver = useQuestionSaver('[ImportTask]');
    const now = useNow(task?.status === "analyzing" || task?.status === "saving");
    // 记录已标记已读的任务编号，切换到另一个任务时重新标记
    const markedRead = useRef<string | null>(null);
    // 状态轮询不带图片；进入待校对时单独取一次题目图片
    const [image, setImage] = useState<{ id: string; data: string | null } | null>(null);
    const [queuePosition, setQueuePosition] = useState<ReviewQueuePosition | null>(null);
    const reviewing = task?.status === "review";

    useEffect(() => {
        if (typeof window === "undefined" || !id) return;
        const position = getReviewQueuePosition(readReviewQueue(window.sessionStorage, "import-task"), id);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 客户端挂载或切题后读取连续校对队列
        setQueuePosition(position);
        if (position?.positionKey) {
            syncQueuePositionAnchor(window.sessionStorage, position.positionKey, id);
        }
    }, [id]);

    const navigateQueueTask = useCallback((targetId: string) => {
        if (typeof window !== "undefined" && queuePosition?.positionKey) {
            syncQueuePositionAnchor(window.sessionStorage, queuePosition.positionKey, targetId);
        }
        router.replace(`/import-tasks/${targetId}`);
    }, [queuePosition, router]);
    useEffect(() => {
        if (!reviewing) return;
        let cancelled = false;
        fetchImportTask(id, { image: true })
            .then((detail) => {
                if (!cancelled) setImage({ id, data: detail.imageData });
            })
            .catch((error: unknown) => frontendLogger.error('[ImportTask]', 'Failed to load task image', { error }));
        return () => {
            cancelled = true;
        };
    }, [id, reviewing]);
    // 未指定错题本时与首页一致：按识别出的学科自动选择名称相近的错题本
    const [notebooks, setNotebooks] = useState<Notebook[] | null>(null);
    useEffect(() => {
        apiClient.get<Notebook[]>("/api/notebooks")
            .then(setNotebooks)
            .catch((error: unknown) => {
                frontendLogger.error('[ImportTask]', 'Failed to fetch notebooks', { error });
                setNotebooks([]);
            });
    }, []);

    // 打开结果即视为已查看
    useEffect(() => {
        if (!task || markedRead.current === task.id || !task.unread) return;
        markedRead.current = task.id;
        actions.markRead(task);
    }, [task, actions]);

    if (notFound) {
        return (
            <main className="mx-auto max-w-3xl px-4 py-6 md:px-8 md:py-8">
                <EmptyState
                    icon={ScanText}
                    title={t.importTasks.notFound}
                    action={<Link href="/import-tasks"><Button>{t.importTasks.viewTasks}</Button></Link>}
                />
            </main>
        );
    }
    if (!task || (task.status === "review" && (!notebooks || image?.id !== id))) return <PageLoading />;
    const subject = task.result?.subject;
    const matchedNotebook = subject ? notebooks?.find((notebook) => notebook.name.includes(subject) || subject.includes(notebook.name)) : undefined;

    // 批次中的题：校对完成或返回时回到本批题目
    const backHref = queuePosition?.returnHref ?? (task.batchId ? `/import-batches/${task.batchId}` : "/import-tasks");
    // 后台重绘配图结束后重新读取任务结果，更新编辑器中的配图
    const reloadFigure = async () => {
        const detail = await fetchImportTask(id);
        return {
            hasFigure: detail.result?.hasFigure === true,
            figureSvg: detail.result?.figureSvg ?? null,
            figureImage: detail.result?.figureImage ?? null,
        };
    };
    const save = async (data: ReviewedQuestion) => {
        const subjectId = task.targetSubjectId ?? data.subjectId ?? null;
        const saved = await saver.run(() => confirmImportTask(task.id, { ...data, subjectId }), subjectId, !task.batchId);
        if (saved && (task.batchId || !subjectId)) {
            if (typeof window !== "undefined") {
                removeFromReviewQueue(window.sessionStorage, "import-task", task.id);
            }
            router.push(backHref, { scroll: false });
        }
        if (!saved) refresh();
    };
    /** 放弃（删除）待校对的题：从连续校对队列移除后返回来源页 */
    const discard = async () => {
        if (!await actions.discard(task)) return;
        if (typeof window !== "undefined") {
            removeFromReviewQueue(window.sessionStorage, "import-task", task.id);
        }
        router.push(backHref, { scroll: false });
    };
    const saveAndNext = async (data: ReviewedQuestion) => {
        const subjectId = task.targetSubjectId ?? data.subjectId ?? null;
        // 连续校对时关闭保存后的默认跳错题本，直接切到队列里的下一道待校对题
        const saved = await saver.run(() => confirmImportTask(task.id, { ...data, subjectId }), subjectId, false);
        if (saved) {
            if (typeof window !== "undefined") {
                const { nextId } = removeFromReviewQueue(window.sessionStorage, "import-task", task.id);
                if (nextId) {
                    router.replace(`/import-tasks/${nextId}`);
                    return;
                }
            }
            router.push(backHref, { scroll: false });
            return;
        }
        refresh();
    };

    return (
        <main className={`mx-auto space-y-4 px-4 py-6 md:px-8 md:py-8 ${task.status === "review" ? "max-w-6xl" : "max-w-3xl"}`}>
            <PageHeader
                backHref={backHref}
                title={task.batchId ? t.importBatch.title : t.importTasks.title}
                description={t.importTasks.status[task.status]}
                actions={task.status === "review" && queuePosition ? (
                    <ReviewQueueNav position={queuePosition} onNavigate={navigateQueueTask} />
                ) : undefined}
            />
            <QuestionSaveError message={saver.saveError} onDismiss={saver.dismissSaveError} />
            {task.status === "review" && task.result ? (
                <CorrectionEditor
                    key={task.id}
                    initialData={{ ...task.result, source: task.result.source ?? task.source }}
                    imagePreview={image?.data ?? null}
                    onSave={save}
                    onSaveAndNext={queuePosition?.nextId ? saveAndNext : undefined}
                    onCancel={() => router.push(backHref, { scroll: false })}
                    onDiscard={() => void discard()}
                    initialSubjectId={task.targetSubjectId || task.subjectId || matchedNotebook?.id}
                    figureTools={(draft, update) => (
                        <ReviewFigureTools
                            originalImageUrl={image?.data ?? null}
                            endpoint={`/api/import-tasks/${id}/figure`}
                            target={`import-task:${id}:figure`}
                            reload={reloadFigure}
                            hasFigure={Boolean(draft.hasFigure || draft.figureSvg || draft.figureImage)}
                            showRemove={false}
                            onChange={(figure) => update(figure)}
                        />
                    )}
                />
            ) : (
                <ImportTaskCard
                    task={task}
                    now={now}
                    onViewItem={() => actions.viewItem(task)}
                    onRetry={() => actions.retry(task)}
                    onDiscard={async () => {
                        if (await actions.discard(task)) router.push(backHref, { scroll: false });
                    }}
                />
            )}
        </main>
    );
}
