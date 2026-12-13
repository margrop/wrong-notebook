import { NextResponse } from "next/server"
import { hash } from "bcryptjs"
import { withAdmin } from "@/lib/api-handler"
import { prisma } from "@/lib/prisma"
import { conflict, internalError, validationError } from "@/lib/api-errors"
import { createLogger } from "@/lib/logger"
import { getAppTimeZone } from "@/lib/config"
import { getDayRange } from "@/lib/date-time"
import { adminUserCreateSchema } from "@/lib/schemas/admin"

const logger = createLogger('api:admin:users');

/** 管理端响应字段：显式排除 password（bcrypt 哈希），避免泄露给浏览器 */
const PUBLIC_USER_SELECT = {
    id: true,
    name: true,
    email: true,
    role: true,
    isActive: true,
    createdAt: true,
} as const;

export const GET = withAdmin(async (req: Request) => {
    try {
        const scope = new URL(req.url).searchParams.get("scope");
        // 页头身份切换菜单只需要启用的非管理员账号，跳过全量计数与 AI 用量聚合查询
        if (scope === "switchable") {
            const switchableUsers = await prisma.user.findMany({
                where: {
                    isActive: true,
                    role: { not: "admin" },
                },
                orderBy: {
                    createdAt: "desc",
                },
                select: {
                    id: true,
                    name: true,
                    email: true,
                },
            });
            return NextResponse.json(switchableUsers);
        }

        const users = await prisma.user.findMany({
            orderBy: {
                createdAt: 'desc'
            },
            select: {
                id: true,
                name: true,
                email: true,
                role: true,
                isActive: true,
                createdAt: true,
                _count: {
                    select: {
                        errorItems: true,
                        practiceRecords: true
                    }
                }
            }
        })

        // 今日 AI 调用次数与 token 用量（含后台掌握概率评估），便于管理员了解用量并设置额度
        const { start, end } = getDayRange(new Date(), getAppTimeZone())
        const today = { createdAt: { gte: start, lt: end } }
        const [usage, tokens] = await Promise.all([
            prisma.aiUsage.groupBy({ by: ['userId'], where: today, _count: { _all: true } }),
            prisma.aiCompletion.groupBy({ by: ['userId'], where: today, _sum: { inputTokens: true, cachedInputTokens: true, outputTokens: true } }),
        ])
        const usageByUser = new Map(usage.map((entry) => [entry.userId, entry._count._all]))
        const tokensByUser = new Map(tokens.map((entry) => [entry.userId, {
            input: entry._sum.inputTokens ?? 0,
            cached: entry._sum.cachedInputTokens ?? 0,
            output: entry._sum.outputTokens ?? 0,
        }]))

        return NextResponse.json(users.map((user) => ({
            ...user,
            aiUsageToday: usageByUser.get(user.id) ?? 0,
            aiTokensToday: tokensByUser.get(user.id) ?? { input: 0, cached: 0, output: 0 },
        })))
    } catch (error) {
        logger.error({ error }, 'Error fetching users');
        return internalError("Failed to fetch users")
    }
})

/**
 * POST /api/admin/users
 * 管理员集中创建孩子/学生账户；账号固定为普通用户，创建后可直接以该账号查看或切换。
 */
export const POST = withAdmin(async (req: Request) => {
    try {
        const parsed = adminUserCreateSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid user data", parsed.error.issues);
        }

        const { email, password, name, educationStage, enrollmentYear } = parsed.data;
        const hashedPassword = await hash(password, 10);
        const created = await prisma.user.create({
            data: {
                email,
                password: hashedPassword,
                name,
                role: "user",
                ...(educationStage ? { educationStage } : {}),
                ...(typeof enrollmentYear === "number" ? { enrollmentYear } : {}),
            },
            select: PUBLIC_USER_SELECT,
        });

        return NextResponse.json(created, { status: 201 });
    } catch (error) {
        if (typeof error === "object" && error !== null && "code" in error && error.code === "P2002") {
            return conflict("User with this email already exists");
        }
        logger.error({ error }, 'Error creating user');
        return internalError("Failed to create user", { error, scope: "api:admin.users" });
    }
})
