/**
 * 导入步骤：按成员邮箱重建错题本共享关系（version 27 起导出）。
 * 同一错题本与成员已存在时按备份更新角色/状态；成员邮箱在本机不存在、或成员即所有者时跳过。
 */
import { isNotebookShareRole, isNotebookShareStatus } from "@/lib/notebook-access";
import type { ImportContext } from "./types";

export async function importNotebookShares(ctx: ImportContext): Promise<void> {
    const { tx, normalized, stats, subjectIdMap } = ctx;

    for (const share of normalized.notebookShares) {
        const subjectId = subjectIdMap.get(share.subjectId);
        if (!subjectId) {
            stats.notebookSharesSkipped++;
            continue;
        }

        const subject = await tx.subject.findUnique({
            where: { id: subjectId },
            select: { userId: true },
        });
        if (!subject) {
            stats.notebookSharesSkipped++;
            continue;
        }

        const member = await tx.user.findUnique({
            where: { email: share.memberEmail },
            select: { id: true },
        });
        if (!member || member.id === subject.userId) {
            stats.notebookSharesSkipped++;
            continue;
        }

        // 邀请人缺失或与成员相同时，以错题本所有者兜底
        let invitedById = subject.userId;
        if (share.invitedByEmail) {
            const inviter = await tx.user.findUnique({
                where: { email: share.invitedByEmail },
                select: { id: true },
            });
            if (inviter && inviter.id !== member.id) invitedById = inviter.id;
        }

        // 新字段总有角色与状态；异常值按最小权限只读、已生效处理
        const role = isNotebookShareRole(share.role) ? share.role : "read";
        const status = isNotebookShareStatus(share.status) ? share.status : "active";

        const existing = await tx.notebookShare.findUnique({
            where: { subjectId_memberId: { subjectId, memberId: member.id } },
            select: { id: true, role: true, status: true },
        });
        if (existing) {
            if (existing.role !== role || existing.status !== status) {
                await tx.notebookShare.update({
                    where: { id: existing.id },
                    data: { role, status, invitedById },
                });
                stats.notebookSharesUpdated++;
            }
            continue;
        }

        await tx.notebookShare.create({
            data: { subjectId, memberId: member.id, invitedById, role, status },
        });
        stats.notebookSharesCreated++;
    }
}
