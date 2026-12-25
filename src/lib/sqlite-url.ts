/**
 * 判断连接字符串是否为 SQLite 文件连接（以 file: 开头）。
 */
export function isSqliteDatabaseUrl(databaseUrl?: string): boolean {
    if (!databaseUrl) return false;
    return databaseUrl.trim().toLowerCase().startsWith("file:");
}

/**
 * 规范化 SQLite 连接字符串：默认补齐 connection_limit=1，
 * 确保 Prisma 连接池所有查询共用同一条已初始化 PRAGMA（busy_timeout / synchronous / foreign_keys）的连接。
 * 若用户已显式配置 connection_limit 或连接非 SQLite，则保持原样。
 */
export function normalizeSqliteDatabaseUrl(databaseUrl?: string): string | undefined {
    if (!databaseUrl) return databaseUrl;
    const trimmed = databaseUrl.trim();
    if (!isSqliteDatabaseUrl(trimmed)) return databaseUrl;
    if (/[?&]connection_limit=/i.test(trimmed)) return trimmed;
    const separator = trimmed.includes("?") ? "&" : "?";
    return `${trimmed}${separator}connection_limit=1`;
}
