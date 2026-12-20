import "server-only";

import { NextAuthOptions } from "next-auth"
import { PrismaAdapter } from "@next-auth/prisma-adapter"
import CredentialsProvider from "next-auth/providers/credentials"
import { prisma } from "@/lib/prisma"
import { compare } from "bcryptjs"
import { createLogger } from "@/lib/logger"
import { DEFAULT_ADMIN_PASSWORD, isDefaultAdminPassword } from "@/lib/default-admin"
import { TOO_MANY_ATTEMPTS } from "@/lib/auth-errors"
import { getClientIp, loginAccountLimiter, loginIpLimiter } from "@/lib/rate-limit"
import { secureAuthCookie } from "@/lib/auth-cookie"

const logger = createLogger('auth');

/**
 * 构建 NextAuth 配置。
 * 传入当前请求时，按实际请求协议动态决定 useSecureCookies 与 sessionToken 的 secure 属性，
 * 使同一实例在配置 NEXTAUTH_URL=https://... 时仍兼容局域网 HTTP 设备（如安卓平板）登录。
 */
export function createAuthOptions(request?: Request): NextAuthOptions {
    const secure = secureAuthCookie(request);

    return {
        adapter: PrismaAdapter(prisma),
        session: {
            strategy: "jwt",
        },
        // @ts-expect-error trustHost is a valid option in newer NextAuth versions but types might be lagging
        trustHost: true,
        useSecureCookies: secure,
        pages: {
            signIn: "/login",
        },
        // Force using a single cookie name to avoid HTTP/HTTPS mismatches in proxy environments
        // This allows running without NEXTAUTH_URL behind Cloudflare Tunnel
        cookies: {
            sessionToken: {
                name: "next-auth.session-token",
                options: {
                    httpOnly: true,
                    sameSite: "lax",
                    path: "/",
                    secure,
                },
            },
        },
        providers: [
            CredentialsProvider({
                name: "Credentials",
                credentials: {
                    email: { label: "Email", type: "email" },
                    password: { label: "Password", type: "password" }
                },
                async authorize(credentials, req) {
                    logger.debug({ email: credentials?.email }, 'Authorize called');
                    if (!credentials?.email || !credentials?.password) {
                        logger.debug('Missing credentials');
                        return null
                    }

                    // 防暴力破解：账号或来源 IP 失败次数过多时，在校验密码前直接拒绝
                    const ip = getClientIp(req?.headers);
                    const accountKey = credentials.email.trim().toLowerCase();
                    if (loginAccountLimiter.retryAfter(accountKey) > 0 || (ip && loginIpLimiter.retryAfter(ip) > 0)) {
                        logger.warn({ email: accountKey, ip }, 'Login locked after too many failed attempts');
                        throw new Error(TOO_MANY_ATTEMPTS)
                    }
                    const recordFailure = () => {
                        loginAccountLimiter.hit(accountKey);
                        if (ip) loginIpLimiter.hit(ip);
                    };

                    const user = await prisma.user.findUnique({
                        where: {
                            email: accountKey
                        }
                    })

                    if (!user) {
                        logger.debug('User not found');
                        recordFailure();
                        return null
                    }

                    // 先校验密码：密码错误时与普通账号一致返回 null 并计入失败限流，
                    // 不提前暴露「账号存在但已停用」，避免无密码枚举禁用账号
                    const isPasswordValid = await compare(credentials.password, user.password)

                    if (!isPasswordValid) {
                        logger.debug('Invalid password');
                        recordFailure();
                        return null
                    }

                    // 密码正确但账号已停用：明确提示，并计入失败限流防止反复探测
                    if (!user.isActive) {
                        logger.warn('User is disabled');
                        recordFailure();
                        throw new Error("Account is disabled")
                    }

                    loginAccountLimiter.reset(accountKey);

                    logger.info({ email: user.email }, 'Login successful');

                    return {
                        id: user.id,
                        email: user.email,
                        name: user.name,
                        role: user.role,
                        mustChangePassword: isDefaultAdminPassword(user.role, credentials.password),
                    }
                }
            })
        ],
        // 仅非生产环境输出 NextAuth 调试日志
        debug: process.env.NODE_ENV !== "production",
        logger: {
            error(code, metadata) {
                logger.error({ code, metadata }, 'NextAuth error');
            },
            warn(code) {
                logger.warn({ code }, 'NextAuth warning');
            },
            debug(code, metadata) {
                logger.debug({ code, metadata }, 'NextAuth debug');
            }
        },
        callbacks: {
            async session({ session, token }) {
                logger.debug({ userId: token.id }, 'Session callback');
                return {
                    ...session,
                    user: {
                        ...session.user,
                        id: token.id,
                        role: token.role,
                        mustChangePassword: token.mustChangePassword === true,
                    }
                }
            },
            async jwt({ token, user, trigger }) {
                if (user) {
                    logger.debug({ userId: user.id }, 'JWT callback - Initial signin');
                    return {
                        ...token,
                        id: user.id,
                        role: user.role,
                        mustChangePassword: user.mustChangePassword === true,
                    }
                }
                // 客户端改完密码后调用 update()，以数据库中的密码为准重新判断，不信任客户端传值
                if (trigger === "update" && token.mustChangePassword) {
                    const dbUser = await prisma.user.findUnique({ where: { id: token.id }, select: { password: true } })
                    const stillDefault = !!dbUser && await compare(DEFAULT_ADMIN_PASSWORD, dbUser.password)
                    logger.info({ userId: token.id, stillDefault }, 'JWT callback - Re-checked default password')
                    return { ...token, mustChangePassword: stillDefault }
                }
                logger.debug('JWT callback - Subsequent call');
                return token
            }
        }
    };
}

export const authOptions: NextAuthOptions = createAuthOptions();

// Log startup check
logger.info({
    NODE_ENV: process.env.NODE_ENV,
    NEXTAUTH_URL: process.env.NEXTAUTH_URL,
    HAS_SECRET: !!process.env.NEXTAUTH_SECRET,
    AUTH_TRUST_HOST: process.env.AUTH_TRUST_HOST
}, 'AuthConfig loading');
