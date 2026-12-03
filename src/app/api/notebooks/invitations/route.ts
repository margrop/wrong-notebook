import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { respondNotebookShareSchema } from "@/lib/schemas/notebook-shares";

const logger = createLogger('api:notebooks:invitations');

/** 当前账号待接受的错题本共享邀请 */
async function listInvitations(userId: string) {
    const shares = await prisma.notebookShare.findMany({
        where: { memberId: userId, status: 'invited' },
        include: {
            subject: { select: { id: true, name: true, stage: true, subjectKey: true, user: { select: { name: true, email: true } } } },
            invitedBy: { select: { name: true, email: true } },
        },
        orderBy: { createdAt: 'desc' },
    });
    return shares.map(({ subject, invitedBy, ...share }) => ({
        ...share,
        notebook: {
            id: subject.id,
            name: subject.name,
            stage: subject.stage,
            subjectKey: subject.subjectKey,
            ownerName: subject.user?.name || subject.user?.email || null,
        },
        invitedByName: invitedBy?.name || invitedBy?.email || null,
    }));
}

/**
 * GET /api/notebooks/invitations
 * 列出待接受的共享邀请，供错题本首页提示
 */
export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    try {
        return NextResponse.json({ invitations: await listInvitations(user.id) });
    } catch (error) {
        logger.error({ error }, 'Error listing notebook invitations');
        return internalError("Failed to list notebook invitations");
    }
});

/**
 * POST /api/notebooks/invitations
 * 成员接受或拒绝邀请；接受后立即按角色生效，拒绝则删除邀请
 */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = respondNotebookShareSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return badRequest("A valid shareId and action are required", parsed.error.issues);

        const share = await prisma.notebookShare.findFirst({
            where: { id: parsed.data.shareId, memberId: user.id, status: 'invited' },
            include: { subject: { select: { id: true, name: true } } },
        });
        if (!share) return notFound("Invitation not found");

        if (parsed.data.action === 'accept') {
            const updated = await prisma.notebookShare.update({
                where: { id: share.id },
                data: { status: 'active' },
            });
            return NextResponse.json({
                shareId: updated.id,
                status: updated.status,
                role: updated.role,
                notebook: share.subject,
            });
        }

        await prisma.notebookShare.delete({ where: { id: share.id } });
        return NextResponse.json({ shareId: share.id, status: 'declined', notebook: share.subject });
    } catch (error) {
        logger.error({ error }, 'Error responding to notebook invitation');
        return internalError("Failed to respond to notebook invitation");
    }
});
