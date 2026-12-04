import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError, taskAlreadyRunning } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getRetagJob, startRetagJob } from "@/lib/tags/retag";
import { consumeAiQuota } from "@/lib/ai-quota";
import { findRunningTask, reserveBackgroundTask } from "@/lib/background-tasks";
import { canWriteNotebook, getNotebookRole } from "@/lib/notebook-access";

const logger = createLogger('api:notebooks:retag');

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/notebooks/:id/retag
 * 查询错题本批量重新生成知识点的进度
 */
async function handleGet(
    _req: Request,
    ctx: AuthenticatedContext & RouteContext
) {
    const { user } = ctx;
    const { id } = await ctx.params;

    if (!(await getNotebookRole(user.id, id))) {
        return notFound("Notebook not found");
    }
    return NextResponse.json(getRetagJob(id));
}

export const GET = withUser<RouteContext>(async (req, ctx) => {
    try {
        return await handleGet(req, ctx);
    } catch (error) {
        logger.error({ error }, 'Error fetching retag job');
        return internalError("Failed to fetch retag status");
    }
});

/**
 * POST /api/notebooks/:id/retag
 * 在后台为错题本中的全部题目重新生成知识点
 */
async function handlePost(
    _req: Request,
    ctx: AuthenticatedContext & RouteContext
) {
    const { user } = ctx;
    const { id } = await ctx.params;

    if (!canWriteNotebook(await getNotebookRole(user.id, id))) {
        return notFound("Notebook not found");
    }

    // 按目标防重复：同一错题本同一时刻只允许一个批量标注任务（reserve 失败返回 409，不扣额度、不调用 AI）
    const target = `notebook:${id}:retag`;
    const handle = reserveBackgroundTask({
        userId: user.id,
        kind: 'retag_notebook',
        link: `/notebooks/${id}`,
        target,
    });
    if (!handle) {
        return taskAlreadyRunning(findRunningTask(user.id, target) ?? { id: '', kind: 'retag_notebook', startedAt: '', target });
    }

    // 其他共享成员已在该错题本上运行同一任务时，直接复用状态，不重复扣额度
    const running = getRetagJob(id);
    if (running?.running) {
        handle.cancel();
        return NextResponse.json(running, { status: 202 });
    }

    let limited;
    try {
        limited = await consumeAiQuota(user, 'retag');
    } catch (error) {
        // 额度查询异常时撤下预占，避免句柄永久停留在 running 导致后续请求一直 409
        handle.cancel();
        throw error;
    }
    if (limited) {
        handle.cancel();
        return limited;
    }

    try {
        return NextResponse.json(await startRetagJob(user.id, id, handle), { status: 202 });
    } catch (error) {
        handle.cancel();
        throw error;
    }
}

export const POST = withUser<RouteContext>(async (req, ctx) => {
    try {
        return await handlePost(req, ctx);
    } catch (error) {
        logger.error({ error }, 'Error starting retag job');
        return internalError("Failed to start retag job");
    }
});
