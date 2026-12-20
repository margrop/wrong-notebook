/**
 * 认证 Cookie secure 判定与按请求动态构建 NextAuth 配置：
 * 确认生产环境在配置了 NEXTAUTH_URL=https://... 时，局域网 HTTP 请求不会收到 Secure Cookie。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@next-auth/prisma-adapter', () => ({ PrismaAdapter: vi.fn(() => ({})) }));
vi.mock('@/lib/logger', () => ({
    createLogger: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
}));

import { secureAuthCookie } from '@/lib/auth-cookie';
import { createAuthOptions } from '@/lib/auth';

describe('secureAuthCookie', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('非生产环境始终返回 false', () => {
        vi.stubEnv('NODE_ENV', 'development');
        vi.stubEnv('NEXTAUTH_URL', 'https://notebook.example.com');

        expect(secureAuthCookie()).toBe(false);
        expect(secureAuthCookie(new Request('https://notebook.example.com/api/auth/signin'))).toBe(false);
    });

    it('生产环境配置 HTTPS NEXTAUTH_URL 时，局域网 HTTP 请求返回 false', () => {
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('NEXTAUTH_URL', 'https://notebook.example.com');

        const lanRequest = new Request('http://192.0.2.10:3000/api/auth/callback/credentials');
        expect(secureAuthCookie(lanRequest)).toBe(false);
    });

    it('生产环境经反代转发 HTTPS（x-forwarded-proto: https）时返回 true', () => {
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('NEXTAUTH_URL', '');

        const proxiedRequest = new Request('http://127.0.0.1:3000/api/auth/callback/credentials', {
            headers: { 'x-forwarded-proto': 'https, http' },
        });
        expect(secureAuthCookie(proxiedRequest)).toBe(true);
    });

    it('生产环境直连 HTTPS URL 时返回 true', () => {
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('NEXTAUTH_URL', '');

        const httpsRequest = new Request('https://notebook.example.com/api/auth/callback/credentials');
        expect(secureAuthCookie(httpsRequest)).toBe(true);
    });

    it('生产环境无请求对象时回退到 NEXTAUTH_URL 协议判断', () => {
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('NEXTAUTH_URL', 'https://notebook.example.com');
        expect(secureAuthCookie()).toBe(true);

        vi.stubEnv('NEXTAUTH_URL', 'http://192.0.2.10:3000');
        expect(secureAuthCookie()).toBe(false);
    });
});

describe('createAuthOptions', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('按请求协议同步设置 useSecureCookies 和 sessionToken.options.secure', () => {
        vi.stubEnv('NODE_ENV', 'production');
        vi.stubEnv('NEXTAUTH_URL', 'https://notebook.example.com');

        const httpOpts = createAuthOptions(new Request('http://192.0.2.10:3000/api/auth/csrf'));
        expect(httpOpts.useSecureCookies).toBe(false);
        expect(httpOpts.cookies?.sessionToken?.options?.secure).toBe(false);

        const httpsOpts = createAuthOptions(new Request('http://127.0.0.1:3000/api/auth/csrf', {
            headers: { 'x-forwarded-proto': 'https' },
        }));
        expect(httpsOpts.useSecureCookies).toBe(true);
        expect(httpsOpts.cookies?.sessionToken?.options?.secure).toBe(true);
    });
});
