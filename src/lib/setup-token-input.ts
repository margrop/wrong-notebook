/**
 * 解析用户在 /initialize 页面粘贴的初始化令牌或完整初始化链接：
 * - 支持直接粘贴 config/setup-token 文件中的纯令牌
 * - 支持粘贴完整 URL（包括含 localhost:3000 的日志链接）
 * - 支持粘贴相对路径（/initialize?token=...）或整行容器日志
 */
export function parseSetupTokenInput(raw: string): string {
    const trimmed = raw.trim().replace(/^["'`<]+|["'`>]+$/g, "").trim();
    if (!trimmed) return "";

    if (/^https?:\/\//i.test(trimmed)) {
        try {
            const url = new URL(trimmed);
            const fromQuery = url.searchParams.get("token")?.trim();
            if (fromQuery) return fromQuery;
        } catch {
            // 非标准 URL（如夹带日志前后文），继续走正则提取
        }
    }

    const match = trimmed.match(/(?:[?&]|\b)token=([A-Za-z0-9_-]+)/i);
    if (match?.[1]) return match[1].trim();

    return trimmed;
}
