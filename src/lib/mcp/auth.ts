import "server-only";

import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import type { User } from "@prisma/client";

const logger = createLogger('mcp:auth');

/** MCP 服务配置：集成密钥、固定默认账号与可选账号白名单 */
export interface McpConfig {
    apiKey: string;
    userEmail: string;
    allowedEmails: string[];
}

/** 解析 MCP_ALLOWED_EMAILS：逗号分隔、去空白、邮箱按小写比较；空值表示只允许默认账号 */
export function readMcpAllowedEmails(): string[] {
    const raw = process.env.MCP_ALLOWED_EMAILS?.trim();
    if (!raw) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const entry of raw.split(',')) {
        const normalized = entry.trim().toLowerCase();
        if (!normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        result.push(normalized);
    }
    return result;
}

/** 读取 MCP 环境变量；密钥或默认目标账号缺失时返回 null（服务未启用） */
export function readMcpConfig(): McpConfig | null {
    const apiKey = process.env.MCP_API_KEY?.trim();
    const userEmail = process.env.MCP_USER_EMAIL?.trim();
    if (!apiKey || !userEmail) return null;
    return { apiKey, userEmail, allowedEmails: readMcpAllowedEmails() };
}

/**
 * 从请求头读取 MCP 集成密钥：优先 Authorization: Bearer，其次 x-api-key。
 */
export function extractMcpApiKey(req: Request): string | null {
    const authorization = req.headers.get("authorization");
    if (authorization?.startsWith("Bearer ")) {
        return authorization.slice("Bearer ".length).trim() || null;
    }
    return req.headers.get("x-api-key")?.trim() || null;
}

/** 定长比较，避免按字符逐位比较泄漏密钥前缀 */
export function isValidMcpApiKey(candidate: string, expected: string): boolean {
    const candidateBuffer = Buffer.from(candidate);
    const expectedBuffer = Buffer.from(expected);
    return candidateBuffer.length === expectedBuffer.length
        && timingSafeEqual(candidateBuffer, expectedBuffer);
}

export type McpAuthResult =
    | { ok: true; user: User; allowedEmails: string[] }
    | { ok: false; status: number; message: string };

/** 按邮箱（含 @）或唯一用户名查找启用账号；用户名重复时返回匹配数 */
async function findActiveAccount(account: string): Promise<{ user: User | null; duplicateName: boolean }> {
    if (account.includes('@')) {
        const user = await prisma.user.findUnique({ where: { email: account.toLowerCase() } });
        return { user: user && user.isActive ? user : null, duplicateName: false };
    }
    const matches = await prisma.user.findMany({
        where: { name: account, isActive: true },
        take: 2,
    });
    return { user: matches.length === 1 ? matches[0] : null, duplicateName: matches.length > 1 };
}

/**
 * 校验集成密钥并解析 MCP_USER_EMAIL（邮箱或用户名）对应的启用账号。
 * 邮箱按规范化小写后精确查找，不回退匹配其他用户的 name；用户名不唯一时拒绝认证。
 * 未配置时返回 503；密钥错误或账号不存在/已停用时返回 401。
 */
export async function authenticateMcpRequest(req: Request): Promise<McpAuthResult> {
    const config = readMcpConfig();
    if (!config) {
        return {
            ok: false,
            status: 503,
            message: "MCP server is not configured: set MCP_API_KEY and MCP_USER_EMAIL",
        };
    }

    const apiKey = extractMcpApiKey(req);
    if (!apiKey || !isValidMcpApiKey(apiKey, config.apiKey)) {
        return { ok: false, status: 401, message: "Missing or invalid MCP API key" };
    }

    const { user, duplicateName } = await findActiveAccount(config.userEmail);
    if (duplicateName) {
        logger.warn({ userEmail: config.userEmail }, 'MCP_USER_EMAIL matches multiple active usernames');
        return {
            ok: false,
            status: 401,
            message: "MCP user matches multiple active usernames; set MCP_USER_EMAIL to the account email",
        };
    }

    if (!user) {
        return { ok: false, status: 401, message: "MCP user not found or disabled" };
    }

    return { ok: true, user, allowedEmails: config.allowedEmails };
}

export type McpTargetUserResult =
    | { ok: true; user: User }
    | { ok: false; message: string };

/**
 * 解析工具调用的可选 account：省略时回落到 MCP_USER_EMAIL 固定账号；
 * 指定时必须命中默认账号或 MCP_ALLOWED_EMAILS 白名单中的启用账号。
 */
export async function resolveMcpTargetUser(
    defaultUser: User,
    account: string | undefined,
    allowedEmails: string[],
): Promise<McpTargetUserResult> {
    const target = account?.trim();
    if (!target) return { ok: true, user: defaultUser };
    if (target.length > 200) return { ok: false, message: "Account identifier is too long" };

    const { user, duplicateName } = await findActiveAccount(target);
    if (duplicateName) {
        return { ok: false, message: "Account matches multiple active usernames; use the account email" };
    }
    if (!user) return { ok: false, message: "Account not found or disabled" };
    if (user.id === defaultUser.id) return { ok: true, user };

    if (allowedEmails.length === 0) {
        return {
            ok: false,
            message: "MCP_ALLOWED_EMAILS is not configured; only the default account can be used",
        };
    }
    const normalizedEmail = user.email.toLowerCase();
    const normalizedName = user.name?.toLowerCase() ?? '';
    if (!allowedEmails.includes(normalizedEmail) && !allowedEmails.includes(normalizedName)) {
        return { ok: false, message: "Account is not listed in MCP_ALLOWED_EMAILS" };
    }
    return { ok: true, user };
}

export interface McpRoutableAccounts {
    defaultAccount: { id: string; email: string; name: string | null };
    routingEnabled: boolean;
    accounts: { id: string; email: string; name: string | null }[];
}

/** 列出当前 MCP 密钥可写入的账号，供 Agent 先查再填 account；白名单为空时仅默认账号 */
export async function listRoutableAccounts(
    defaultUser: User,
    allowedEmails: string[],
): Promise<McpRoutableAccounts> {
    const accounts = new Map<string, { id: string; email: string; name: string | null }>();
    const defaultAccount = { id: defaultUser.id, email: defaultUser.email, name: defaultUser.name };
    accounts.set(defaultUser.id, defaultAccount);

    for (const entry of allowedEmails) {
        const { user } = await findActiveAccount(entry);
        if (user) accounts.set(user.id, { id: user.id, email: user.email, name: user.name });
    }

    return {
        defaultAccount,
        routingEnabled: allowedEmails.length > 0,
        accounts: Array.from(accounts.values()),
    };
}
