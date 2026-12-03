/**
 * 认证 Cookie 的 secure 判定：生产环境只有在明确 HTTPS 时才加 secure，
 * 否则局域网 HTTP 部署（Docker/NAS/桌面版）的浏览器会拒收 Cookie，导致登录态或
 * 「以他人身份查看」完全失效。
 *
 * 判定顺序：
 * 1. 非生产环境一律不加 secure，便于本地 HTTP 调试；
 * 2. NEXTAUTH_URL 显式声明 https 时加 secure；
 * 3. 路由层能拿到请求时，按请求协议是否为 https 判定。
 */
export function useSecureAuthCookie(request?: Request): boolean {
    if (process.env.NODE_ENV !== "production") return false;
    if (process.env.NEXTAUTH_URL?.startsWith("https")) return true;
    if (!request) return false;
    try {
        return new URL(request.url).protocol === "https:";
    } catch {
        return false;
    }
}
