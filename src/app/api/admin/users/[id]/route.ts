import { NextResponse } from "next/server"
import { hash } from "bcryptjs"
import { withAdmin } from "@/lib/api-handler"
import type { AuthenticatedContext } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { badRequest, notFound, internalError } from "@/lib/api-errors"
import { notifyAiAccountUsersDeleted } from "@/lib/ai/account-provider"
import { createLogger } from "@/lib/logger"
import { adminUserUpdateSchema } from "@/lib/schemas/admin"
import { loginAccountLimiter } from "@/lib/rate-limit"

const logger = createLogger('api:admin:users:id');

/** 管理端响应字段：显式排除 password（bcrypt 哈希），避免泄露给浏览器 */
const PUBLIC_USER_SELECT = {
    id: true,
    name: true,
    email: true,
    role: true,
    isActive: true,
    createdAt: true,
} as const;

type RouteContext = { params: Promise<{ id: string }> };

async function handlePatch(req: Request, { session, params }: RouteContext & AuthenticatedContext) {
    const { id } = await params;

    try {
        const parsed = adminUserUpdateSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return badRequest("Invalid request body");
        const { isActive, role, password } = parsed.data;

        const targetUser = await prisma.user.findUnique({
            where: { id }
        })

        if (!targetUser) {
            return notFound("User not found")
        }

        // 保留原有保护：不能禁用自己，也不能禁用超级管理员
        if (isActive === false) {
            if (id === session?.user.id) {
                return badRequest("Cannot disable your own account")
            }
            if (targetUser.email === 'admin@localhost') {
                return badRequest("Cannot disable super admin")
            }
        }

        // 角色修改：不能改自己的角色，也不能改超级管理员的角色
        if (role !== undefined) {
            if (id === session?.user.id) {
                return badRequest("Cannot change your own role")
            }
            if (targetUser.email === 'admin@localhost') {
                return badRequest("Cannot change super admin role")
            }
        }

        const data: { isActive?: boolean; role?: "admin" | "user"; password?: string } = {}
        if (isActive !== undefined) data.isActive = isActive
        if (role !== undefined) data.role = role
        if (password !== undefined) data.password = await hash(password, 10)

        const user = await prisma.user.update({
            where: {
                id
            },
            data,
            select: PUBLIC_USER_SELECT,
        })

        if (password !== undefined) {
            // 管理员重置密码后立即解除该账号的登录失败锁定
            loginAccountLimiter.reset(user.email.trim().toLowerCase())
        }

        return NextResponse.json(user)
    } catch (error) {
        logger.error({ error }, 'Error updating user');
        return internalError("Failed to update user")
    }
}

async function handleDelete(_req: Request, { session, params }: RouteContext & AuthenticatedContext) {
    const { id } = await params;

    try {
        // Prevent deleting self
        if (id === session?.user.id) {
            return badRequest("Cannot delete your own account")
        }

        // Prevent deleting super admin
        const targetUser = await prisma.user.findUnique({
            where: { id }
        })

        if (!targetUser) {
            return notFound("User not found")
        }

        if (targetUser.role === 'admin') {
            if (targetUser.email === 'admin@localhost') {
                return badRequest("Cannot delete super admin")
            }
        }

        const user = await prisma.user.delete({
            where: {
                id
            },
            select: PUBLIC_USER_SELECT,
        })
        await notifyAiAccountUsersDeleted([user.id])

        return NextResponse.json(user)
    } catch (error) {
        logger.error({ error }, 'Error deleting user');
        return internalError("Failed to delete user")
    }
}

export const PATCH = withAdmin(handlePatch);
export const DELETE = withAdmin(handleDelete);
