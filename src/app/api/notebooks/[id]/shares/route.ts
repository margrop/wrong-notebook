import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, conflict, forbidden, notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getNotebookRole } from "@/lib/notebook-access";
import { inviteNotebookShareSchema, updateNotebookShareSchema } from "@/lib/schemas/notebook-shares";

const logger = createLogger('api:notebooks:id:shares');

type RouteContext = { params: Promise<{ id: string }> };

/** 共享关系及成员/邀请人显示名 */
async function listShares(subjectId: string) {
    const shares = await prisma.notebookShare.findMany({
        where: { subjectId },
        include: {
            member: { select: { name: true, email: true } },
            invitedBy: { select: { name: true, email: true } },
        },
        orderBy: { createdAt: 'asc' },
    });
    return shares.map(({ member, invitedBy, ...share }) => ({
        ...share,
        memberName: member?.name || member?.email || null,
        invitedByName: invitedBy?.name || invitedBy?.email || null,
    }));
}

/**
 * GET /api/notebooks/[id]/shares
 * 所有者查看成员与待接受的邀请；共享成员只能看到自己那条
 */
export const GET = withUser<RouteContext>(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const role = await getNotebookRole(user.id, id);
        if (!role) return forbidden("Not authorized to access this notebook");

        const shares = await listShares(id);
        return NextResponse.json({
            role,
            shares: role === 'owner'
                ? shares
                : shares.filter((share) => share.memberId === user.id),
        });
    } catch (error) {
        logger.error({ error }, 'Error listing notebook shares');
        return internalError("Failed to list notebook shares");
    }
});

/**
 * POST /api/notebooks/[id]/shares
 * 所有者按邮箱邀请账号；已存在邀请时更新角色，已生效时返回冲突
 */
export const POST = withUser<RouteContext>(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const role = await getNotebookRole(user.id, id);
        if (role !== 'owner') return forbidden("Only the notebook owner can invite members");

        const parsed = inviteNotebookShareSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return badRequest("A valid member email and role are required", parsed.error.issues);
        }
        const { email, role: shareRole } = parsed.data;

        const target = await prisma.user.findUnique({
            where: { email },
            select: { id: true, name: true, email: true, isActive: true },
        });
        if (!target || target.isActive === false) return notFound("User not found");
        if (target.id === user.id) return badRequest("Cannot share a notebook with its owner");

        const existing = await prisma.notebookShare.findUnique({
            where: { subjectId_memberId: { subjectId: id, memberId: target.id } },
            select: { id: true, status: true },
        });
        if (existing?.status === 'active') {
            return conflict("This member already has access to the notebook");
        }

        const share = existing
            ? await prisma.notebookShare.update({
                where: { id: existing.id },
                data: { role: shareRole, invitedById: user.id },
                include: { member: { select: { name: true, email: true } } },
            })
            : await prisma.notebookShare.create({
                data: { subjectId: id, memberId: target.id, invitedById: user.id, role: shareRole, status: 'invited' },
                include: { member: { select: { name: true, email: true } } },
            });

        const { member, ...entry } = share;
        return NextResponse.json({
            ...entry,
            memberName: member?.name || member?.email || null,
            invitedByName: user.name || user.email,
        }, { status: existing ? 200 : 201 });
    } catch (error) {
        logger.error({ error }, 'Error inviting notebook member');
        return internalError("Failed to invite notebook member");
    }
});

/**
 * PATCH /api/notebooks/[id]/shares
 * 所有者调整成员角色（只读/可编辑）
 */
export const PATCH = withUser<RouteContext>(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const role = await getNotebookRole(user.id, id);
        if (role !== 'owner') return forbidden("Only the notebook owner can change member roles");

        const parsed = updateNotebookShareSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return badRequest("A valid shareId and role are required", parsed.error.issues);

        const share = await prisma.notebookShare.findFirst({
            where: { id: parsed.data.shareId, subjectId: id },
            select: { id: true },
        });
        if (!share) return notFound("Share not found");

        const updated = await prisma.notebookShare.update({
            where: { id: share.id },
            data: { role: parsed.data.role },
            include: { member: { select: { name: true, email: true } } },
        });
        const { member, ...entry } = updated;
        return NextResponse.json({ ...entry, memberName: member?.name || member?.email || null });
    } catch (error) {
        logger.error({ error }, 'Error updating notebook member role');
        return internalError("Failed to update notebook member role");
    }
});

/**
 * DELETE /api/notebooks/[id]/shares?shareId=...
 * 所有者移除成员（邀请与已生效都可移除）；共享成员可退出自己的共享
 */
export const DELETE = withUser<RouteContext>(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;

    try {
        const role = await getNotebookRole(user.id, id);
        if (!role) return forbidden("Not authorized to access this notebook");

        const shareId = new URL(req.url).searchParams.get('shareId')?.trim();
        if (!shareId) return badRequest("shareId is required");

        const share = await prisma.notebookShare.findFirst({
            where: { id: shareId, subjectId: id },
            select: { id: true, memberId: true, status: true },
        });
        if (!share) return notFound("Share not found");
        if (role !== 'owner' && share.memberId !== user.id) {
            return forbidden("Only the owner can remove other members");
        }

        await prisma.notebookShare.delete({ where: { id: share.id } });
        return NextResponse.json({ removed: true, status: share.status });
    } catch (error) {
        logger.error({ error }, 'Error removing notebook member');
        return internalError("Failed to remove notebook member");
    }
});
