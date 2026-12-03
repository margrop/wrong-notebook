import { z } from "zod";
import { NOTEBOOK_SHARE_ROLES } from "@/lib/notebook-access";

/** 所有者邀请成员：按邮箱定位账号，角色默认只读 */
export const inviteNotebookShareSchema = z.object({
    email: z.string().trim().toLowerCase().email(),
    role: z.enum(NOTEBOOK_SHARE_ROLES).default("read"),
});

/** 所有者调整已生效成员的角色，或撤销邀请 */
export const updateNotebookShareSchema = z.object({
    shareId: z.string().min(1),
    role: z.enum(NOTEBOOK_SHARE_ROLES),
});

/** 成员接受或拒绝邀请 */
export const respondNotebookShareSchema = z.object({
    shareId: z.string().min(1),
    action: z.enum(["accept", "decline"]),
});
