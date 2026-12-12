/** 管理员「以某用户身份查看」的共享常量 */
export const ADMIN_VIEW_AS_COOKIE = "wn_admin_view_as";
/** 8 小时，足够一次查看/练习/打印流程 */
export const ADMIN_VIEW_AS_MAX_AGE = 8 * 60 * 60;

/**
 * 资源详情页路径前缀与对应的安全列表页映射。
 * 切换/退出 view-as 身份时，当前若位于原账号的资源详情页，直接 reload 会因目标账号无权访问原 ID 而报错，需回退到对应列表页。
 */
const DETAIL_FALLBACK_ROUTES: ReadonlyArray<{ pattern: RegExp; fallback: string }> = [
    { pattern: /^\/notebooks\/[^/]+/, fallback: "/notebooks" },
    { pattern: /^\/error-items\/[^/]+/, fallback: "/notebooks" },
    { pattern: /^\/exams\/[^/]+/, fallback: "/exams" },
    { pattern: /^\/import-tasks\/[^/]+/, fallback: "/import-tasks" },
    { pattern: /^\/import-batches\/[^/]+/, fallback: "/import-tasks" },
    { pattern: /^\/admin\/user\/[^/]+/, fallback: "/notebooks" },
];

/** 若当前路径属于与单条资源绑定的详情页，返回切换身份后应跳转的安全路径；顶层页面返回 null（原地刷新即可） */
export function resolveViewAsRedirectPath(pathname: string): string | null {
    const matched = DETAIL_FALLBACK_ROUTES.find(({ pattern }) => pattern.test(pathname));
    return matched ? matched.fallback : null;
}

/** 同源标签页共用身份 Cookie，切换后同步刷新，避免身份提示和操作归属不一致。 */
export function watchViewAsChanges() {
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("wn-view-as");
    const refresh = () => window.location.replace(resolveViewAsRedirectPath(window.location.pathname) ?? window.location.href);
    const onShow = (event: PageTransitionEvent) => {
        if (event.persisted) refresh();
    };
    channel?.addEventListener("message", refresh);
    window.addEventListener("pageshow", onShow);
    return () => {
        window.removeEventListener("pageshow", onShow);
        channel?.close();
    };
}

/** 切换或退出 view-as 后刷新业务数据：客户端页面依赖挂载期请求，必须整页刷新或跳转 */
export function navigateAfterViewAsChange(explicitDestination?: string) {
    if (typeof window === "undefined") return;
    if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("wn-view-as");
        channel.postMessage("changed");
        channel.close();
    }
    const target = explicitDestination ?? resolveViewAsRedirectPath(window.location.pathname);
    if (target) {
        // view-as 切换后需整页跳转以关闭弹窗并按新身份重新挂载全部客户端页面
        window.location.assign(target);
        return;
    }
    window.location.reload();
}
