/**
 * 认证 Cookie 的 secure 判定：生产环境只有在明确 HTTPS 时才加 secure，
 * 否则局域网 HTTP 部署（Docker/NAS/桌面版/安卓平板局域网直连）的浏览器会拒收 Cookie，
 * 导致登录态或「以他人身份查看」完全失效。
 *
 * 判定顺序：
 * 1. 非生产环境一律不加 secure，便于本地 HTTP 调试；
 * 2. 路由层拿到请求时，以实际请求协议为准（优先 x-forwarded-proto，其次 request.url），
 *    避免配置了 NEXTAUTH_URL=https://... 后阻断同实例的局域网 HTTP 访问；
 * 3. 无请求对象时，回退到 NEXTAUTH_URL 是否以 https 开头。
 */
export function secureAuthCookie(request?: Request): boolean {
    if (process.env.NODE_ENV !== "production") return false;
    if (request) {
        const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
        if (forwardedProto === "https") return true;
        if (forwardedProto === "http") return false;
        try {
            return new URL(request.url).protocol === "https:";
        } catch {
            return false;
        }
    }
    return Boolean(process.env.NEXTAUTH_URL?.startsWith("https"));
}
