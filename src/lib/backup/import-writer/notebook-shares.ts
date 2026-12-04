/**
 * 导入步骤：按成员邮箱重建错题本共享关系（version 27 起导出）。
 * 管理员整站导入沿用备份中的邀请人与状态；普通用户导入只建立待接受邀请，避免绕过同意机制强行生效。
 * 普通用户导入不累计共享统计，防止按响应计数枚举站内已注册邮箱。
 * 同一错题本与成员已存在时按备份更新角色；普通用户不改写已有关系的状态与邀请人。
 * 成员邮箱在本机不存在、或成员即所有者时跳过。
 */
import { isNotebookShareRole, isNotebookShareStatus } from "@/lib/notebook-access";
import type { ImportContext } from "./types";

export async function importNotebookShares(ctx: ImportContext): Promise<void> {
    const { tx, normalized, stats, subjectIdMap, user, importAll } = ctx;
    // 仅管理员整站恢复时才报告逐条共享统计，避免普通用户按 created/skipped 区分邮箱是否存在
    const countStats = importAll;

    for (const share of normalized.notebookShares) {
        const subjectId = subjectIdMap.get(share.subjectId);
        if (!subjectId) {
            if (countStats) stats.notebookSharesSkipped++;
            continue;
        }

        const subject = await tx.subject.findUnique({
            where: { id: subjectId },
            select: { userId: true },
        });
        if (!subject) {
            if (countStats) stats.notebookSharesSkipped++;
            continue;
        }

        const member = await tx.user.findUnique({
            where: { email: share.memberEmail },
            select: { id: true },
        });
        if (!member || member.id === subject.userId) {
            if (countStats) stats.notebookSharesSkipped++;
            continue;
        }

        // 普通用户导入以当前账号为邀请人；管理员整站恢复沿用备份中的邀请人，缺失或与成员相同时以所有者兜底
        let invitedById = user.id;
        if (importAll) {
            invitedById = subject.userId;
            if (share.invitedByEmail) {
                const inviter = await tx.user.findUnique({
                    where: { email: share.invitedByEmail },
                    select: { id: true },
                });
                if (inviter && inviter.id !== member.id) invitedById = inviter.id;
            }
        }

        // 新字段总有角色与状态；异常值按最小权限只读。管理员按备份状态恢复，普通用户一律先邀请
        const role = isNotebookShareRole(share.role) ? share.role : "read";
        const status = importAll && isNotebookShareStatus(share.status) ? share.status : "invited";

        const existing = await tx.notebookShare.findUnique({
            where: { subjectId_memberId: { subjectId, memberId: member.id } },
            select: { id: true, role: true, status: true, invitedById: true },
        });
        if (existing) {
            // 已有关系保留原状态与邀请人；普通导入不能把 invited 直接升级为 active
            const nextStatus = importAll ? status : existing.status;
            const nextInvitedById = importAll ? invitedById : existing.invitedById;
            if (existing.role !== role || existing.status !== nextStatus || existing.invitedById !== nextInvitedById) {
                await tx.notebookShare.update({
                    where: { id: existing.id },
                    data: { role, status: nextStatus, invitedById: nextInvitedById },
                });
                if (countStats) stats.notebookSharesUpdated++;
            }
            continue;
        }

        await tx.notebookShare.create({
            data: { subjectId, memberId: member.id, invitedById, role, status },
        });
        if (countStats) stats.notebookSharesCreated++;
    }
}
