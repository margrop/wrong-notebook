import "server-only";

import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";
import { getErrorMessage } from "@/lib/error-message";

const logger = createLogger("sqlite:pragmas");

/** 默认 SQLite 锁等待超时时间（毫秒） */
export const DEFAULT_SQLITE_BUSY_TIMEOUT_MS = 30000;

export interface SqlitePragmaClient {
    $queryRawUnsafe<T = unknown>(query: string): Promise<T>;
}

export interface EnsureSqlitePragmasOptions {
    /** 数据库客户端，默认使用全局 prisma 单例 */
    client?: SqlitePragmaClient;
    /** 数据库连接字符串，默认读取 process.env.DATABASE_URL */
    databaseUrl?: string;
    /** 覆盖 busy_timeout（毫秒）；未传入时读取 SQLITE_BUSY_TIMEOUT_MS 环境变量，默认 30000 */
    busyTimeoutMs?: number;
    /** 当前 Next.js 阶段，默认读取 process.env.NEXT_PHASE */
    nextPhase?: string;
}

const initializedClients = new WeakSet<object>();

/**
 * 解析 SQLite busy_timeout（毫秒），仅接受正整数；非法值回退默认值。
 */
export function resolveSqliteBusyTimeoutMs(override?: number, envValue = process.env.SQLITE_BUSY_TIMEOUT_MS): number {
    if (typeof override === "number" && Number.isInteger(override) && override > 0) {
        return override;
    }
    if (typeof envValue === "string" && /^\d+$/.test(envValue.trim())) {
        const parsed = Number.parseInt(envValue.trim(), 10);
        if (Number.isSafeInteger(parsed) && parsed > 0) {
            return parsed;
        }
    }
    return DEFAULT_SQLITE_BUSY_TIMEOUT_MS;
}

/**
 * 判断连接字符串是否为 SQLite 文件连接（以 file: 开头）。
 */
export function isSqliteDatabaseUrl(databaseUrl?: string): boolean {
    if (!databaseUrl) return false;
    return databaseUrl.trim().toLowerCase().startsWith("file:");
}

/**
 * 在进程首次初始化 SQLite 数据库连接后幂等设置生产级并发参数：
 * - journal_mode = WAL（读写不互斥，兼容 Litestream 增量备份）
 * - busy_timeout = 30000（支持 SQLITE_BUSY_TIMEOUT_MS 覆盖）
 * - synchronous = NORMAL（WAL 模式下安全且显著提升写入吞吐）
 * - foreign_keys = ON
 *
 * 构建阶段或非 SQLite 连接直接跳过；执行失败仅记录警告，不阻塞进程启动。
 */
export async function ensureSqlitePragmas(options: EnsureSqlitePragmasOptions = {}): Promise<boolean> {
    const nextPhase = options.nextPhase ?? process.env.NEXT_PHASE;
    if (nextPhase === "phase-production-build") {
        return false;
    }

    const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
    if (!isSqliteDatabaseUrl(databaseUrl)) {
        return false;
    }

    const client: SqlitePragmaClient = options.client ?? prisma;
    if (initializedClients.has(client)) {
        return false;
    }

    const busyTimeoutMs = resolveSqliteBusyTimeoutMs(options.busyTimeoutMs);

    try {
        await client.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
        await client.$queryRawUnsafe(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
        await client.$queryRawUnsafe("PRAGMA synchronous = NORMAL;");
        await client.$queryRawUnsafe("PRAGMA foreign_keys = ON;");
        initializedClients.add(client);
        logger.info({ busyTimeoutMs }, "SQLite PRAGMA 并发参数已初始化");
        return true;
    } catch (error) {
        logger.warn({ err: getErrorMessage(error) }, "SQLite PRAGMA 初始化失败，已跳过");
        return false;
    }
}

/** 仅供测试重置单个客户端的初始化状态 */
export function resetSqlitePragmasForTest(client: SqlitePragmaClient = prisma): void {
    initializedClients.delete(client);
}
