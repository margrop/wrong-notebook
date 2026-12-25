import { NextResponse } from "next/server"
import { hash } from "bcryptjs"
import { prisma } from "@/lib/prisma"
import { z } from "zod"
import { conflict, tooManyRequests, validationError } from "@/lib/api-errors"
import { getAppConfig } from "@/lib/config"
import { getClientIp, registerIpLimiter } from "@/lib/rate-limit"

const userSchema = z.object({
    // 支持标准邮箱和本地邮箱（如 user@localhost）
    email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+$/, "Invalid email format"),
    password: z.string().min(6).max(128),
    name: z.string().trim().min(1).max(100),
    educationStage: z.preprocess(
        (val) => (val === '' ? undefined : val),
        z.enum(["primary", "junior_high", "senior_high", "university"]).optional()
    ),
    enrollmentYear: z.number().int().min(1990).max(2100).optional(),
})

export async function POST(req: Request) {
    try {
        // 检查是否允许注册
        const config = getAppConfig();
        if (config.allowRegistration !== true) {
            return NextResponse.json(
                { user: null, message: "Registration is currently disabled" },
                { status: 403 }
            );
        }

        // 同一 IP 每小时提交次数有限，防止批量注册或枚举邮箱
        const ip = getClientIp(req.headers)
        if (ip) {
            const retryAfter = registerIpLimiter.retryAfter(ip)
            if (retryAfter > 0) {
                return tooManyRequests(retryAfter)
            }
            registerIpLimiter.hit(ip)
        }

        const body = await req.json()
        const { email, password, name, educationStage, enrollmentYear } = userSchema.parse(body)

        const existingUser = await prisma.user.findUnique({
            where: { email }
        })

        if (existingUser) {
            return NextResponse.json(
                { user: null, message: "User with this email already exists" },
                { status: 409 }
            )
        }

        const hashedPassword = await hash(password, 12)
        const newUser = await prisma.user.create({
            data: {
                email,
                name,
                password: hashedPassword,
                educationStage,
                enrollmentYear
            }
        })

        const { password: newUserPassword, ...rest } = newUser

        return NextResponse.json(
            { user: rest, message: "User created successfully" },
            { status: 201 }
        )
    } catch (error) {
        if (error instanceof z.ZodError) {
            return validationError("Invalid registration data", error.issues);
        }
        // 并发注册同一邮箱时 findUnique 可能都返回空，create 撞唯一约束应返回 409 而非 500
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
            return conflict("User with this email already exists");
        }
        return NextResponse.json(
            { user: null, message: "Something went wrong" },
            { status: 500 }
        )
    }
}
