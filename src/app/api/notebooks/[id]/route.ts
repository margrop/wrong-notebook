import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { forbidden, notFound, badRequest, internalError } from "@/lib/api-errors";
import { updateNotebookSchema } from "@/lib/schemas/notebooks";
import { createLogger } from "@/lib/logger";
import { isNotebookShareRole } from "@/lib/notebook-access";
import { isAdmin } from "@/lib/auth-utils";

const logger = createLogger('api:notebooks:id');

type RouteContext = { params: Promise<{ id: string }> };

/** 读取错题本及当前账号角色；成员名单只给所有者 */
async function findNotebookForUser(id: string, userId: string) {
    const notebook = await prisma.subject.findUnique({
        where: { id },
        include: {
            _count: { select: { errorItems: true } },
            user: { select: { name: true, email: true } },
            shares: {
                include: { member: { select: { name: true, email: true } } },
                orderBy: { createdAt: 'asc' },
            },
        },
    });
    if (!notebook) return { exists: false, role: null, notebook: null };

    const isOwner = notebook.userId === userId;
    const share = notebook.shares.find((entry) => entry.memberId === userId && entry.status === 'active');
    const role = isOwner ? 'owner' : isNotebookShareRole(share?.role) ? share.role : null;
    if (!role) return { exists: true, role: null, notebook: null };

    const { user: owner, shares, ...subject } = notebook;
    return {
        exists: true,
        role,
        notebook: {
            ...subject,
            ownerName: owner?.name || owner?.email || null,
            role,
            ...(isOwner ? {} : { shareId: share?.id }),
            ...(isOwner ? {
                shares: shares.map(({ member, ...entry }) => ({
                    id: entry.id,
                    memberId: entry.memberId,
                    memberName: member?.name || member?.email || null,
                    role: entry.role,
                    status: entry.status,
                    createdAt: entry.createdAt,
                })),
            } : {}),
        },
    };
}

/**
 * GET /api/notebooks/[id]
 * 获取单个错题本详情：所有者与已接受共享的成员都可读
 */
async function handleGet(
    _req: Request,
    ctx: AuthenticatedContext & RouteContext
) {
    const { user } = ctx;
    const { id } = await ctx.params;

    const found = await findNotebookForUser(id, user.id);
    if (!found.exists) {
        return notFound("Notebook not found");
    }
    if (!found.role) {
        return forbidden("Not authorized to access this notebook");
    }

    return NextResponse.json(found.notebook);
}

export const GET = withUser<RouteContext>(async (req, ctx) => {
    try {
        return await handleGet(req, ctx);
    } catch (error) {
        logger.error({ error }, 'Error fetching notebook');
        return internalError("Failed to fetch notebook");
    }
});

/**
 * PUT /api/notebooks/[id]
 * 更新错题本名称；改名属于所有者权限，共享成员只改题目内容
 */
async function handlePut(
    req: Request,
    ctx: AuthenticatedContext & RouteContext
) {
    const { user } = ctx;
    const { id } = await ctx.params;

    const notebook = await prisma.subject.findUnique({
        where: { id },
    });

    if (!notebook) {
        return notFound("Notebook not found");
    }

    if (notebook.userId !== user.id) {
        return forbidden("Not authorized to update this notebook");
    }

    const parsed = updateNotebookSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
        return badRequest("Notebook name is required");
    }
    const { name } = parsed.data;

    const updated = await prisma.subject.update({
        where: { id },
        data: {
            name: name.trim(),
        },
        include: {
            _count: {
                select: {
                    errorItems: true,
                },
            },
        },
    });

    return NextResponse.json({ ...updated, role: 'owner' });
}

export const PUT = withUser<RouteContext>(async (req, ctx) => {
    try {
        return await handlePut(req, ctx);
    } catch (error) {
        logger.error({ error }, 'Error updating notebook');
        return internalError("Failed to update notebook");
    }
});

/**
 * DELETE /api/notebooks/[id]
 * 删除错题本；仅所有者可删除，删除后共享关系随外键级联失效
 */
async function handleDelete(
    _req: Request,
    ctx: AuthenticatedContext & RouteContext
) {
    const { user } = ctx;
    const { id } = await ctx.params;

    const notebook = await prisma.subject.findUnique({
        where: { id },
        include: {
            _count: {
                select: {
                    errorItems: true,
                },
            },
        },
    });

    if (!notebook) {
        return notFound("Notebook not found");
    }

    if (notebook.userId !== user.id && !isAdmin(user)) {
        return forbidden("Only the owner or an administrator can delete this notebook");
    }

    // 检查是否有错题
    if (notebook._count.errorItems > 0) {
        return badRequest("Cannot delete notebook with error items. Please move or delete all items first.");
    }

    // 非空校验与删除放进同一条件写操作：并发写入的错题不会被数据库级联静默清空
    const deleted = await prisma.subject.deleteMany({
        where: { id, ...(isAdmin(user) ? {} : { userId: user.id }), errorItems: { none: {} } },
    });
    if (deleted.count === 0) {
        // 校验后有人写入错题或被并发删除：重新查询区分 404/403/400
        const current = await prisma.subject.findUnique({
            where: { id },
            include: { _count: { select: { errorItems: true } } },
        });
        if (!current) {
            return notFound("Notebook not found");
        }
        if (current.userId !== user.id && !isAdmin(user)) {
            return forbidden("Only the owner or an administrator can delete this notebook");
        }
        return badRequest("Cannot delete notebook with error items. Please move or delete all items first.");
    }

    return NextResponse.json({ message: "Notebook deleted successfully" });
}

export const DELETE = withUser<RouteContext>(async (req, ctx) => {
    try {
        return await handleDelete(req, ctx);
    } catch (error) {
        logger.error({ error }, 'Error deleting notebook');
        return internalError("Failed to delete notebook");
    }
});
