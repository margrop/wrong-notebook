/** 管理员「以某用户身份查看」的共享常量 */
export const ADMIN_VIEW_AS_COOKIE = "wn_admin_view_as";
/** 8 小时，足够一次查看/练习/打印流程 */
export const ADMIN_VIEW_AS_MAX_AGE = 8 * 60 * 60;

const VIEW_AS_CHANNEL_NAME = "wn-view-as";
const VIEW_AS_TAB_ID = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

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

/**
 * 带单账号资源 ID 查询参数的页面：
 * 切换/退出 view-as 身份时若保留查询串直接 reload，会带着上一个账号的资源 ID 请求接口导致 403/404，需剥离参数跳转回安全页。
 */
const QUERY_SCOPED_FALLBACKS: ReadonlyArray<{ pathname: string; params: ReadonlyArray<string>; fallback: string }> = [
    { pathname: "/", params: ["notebook"], fallback: "/" },
    { pathname: "/practice", params: ["id", "questionId"], fallback: "/practice" },
    { pathname: "/review", params: ["itemId", "session"], fallback: "/review" },
    { pathname: "/stats", params: ["subject"], fallback: "/stats" },
    { pathname: "/print-preview", params: ["ids", "selection", "subjectId"], fallback: "/notebooks" },
];

/** 与当前账号资源强绑定的 sessionStorage 键前缀，切换身份时统一清理避免跨账号串号 */
const ACCOUNT_SCOPED_SESSION_PREFIXES: ReadonlyArray<string> = [
    "error-list-position:",
    "list-return-position:",
    "review-queue:",
    "print-preview-selection:",
    "import-batch-text-fix:",
];

/** 若当前路径或查询参数与单条资源绑定，返回切换身份后应跳转的安全路径；顶层页面返回 null（原地刷新即可） */
export function resolveViewAsRedirectPath(pathname: string, search = ""): string | null {
    const matched = DETAIL_FALLBACK_ROUTES.find(({ pattern }) => pattern.test(pathname));
    if (matched) return matched.fallback;

    if (search) {
        const searchParams = new URLSearchParams(search);
        const queryMatch = QUERY_SCOPED_FALLBACKS.find(
            (rule) => rule.pathname === pathname && rule.params.some((key) => searchParams.has(key)),
        );
        if (queryMatch) return queryMatch.fallback;
    }
    return null;
}

/** 清理与原账号资源强绑定的 sessionStorage 项，避免切号后返回位置、连续核对队列或打印选区串号 */
export function clearAccountScopedSessionStorage() {
    if (typeof window === "undefined") return;
    try {
        for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
            const key = window.sessionStorage.key(i);
            if (key && ACCOUNT_SCOPED_SESSION_PREFIXES.some((prefix) => key.startsWith(prefix))) {
                window.sessionStorage.removeItem(key);
            }
        }
    } catch {
        // 隐私模式或存储不可用时忽略
    }
}

/** 同源标签页共用身份 Cookie，切换后同步刷新，避免身份提示和操作归属不一致。 */
export function watchViewAsChanges() {
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(VIEW_AS_CHANNEL_NAME);
    const refresh = () => {
        clearAccountScopedSessionStorage();
        window.location.replace(resolveViewAsRedirectPath(window.location.pathname, window.location.search) ?? window.location.href);
    };
    const onMessage = (event: MessageEvent) => {
        // 忽略本标签页自己发出的广播，避免同页两个 BroadcastChannel 实例互发消息覆盖显式跳转目标
        if (event.data && typeof event.data === "object" && (event.data as { sender?: string }).sender === VIEW_AS_TAB_ID) {
            return;
        }
        refresh();
    };
    const onShow = (event: PageTransitionEvent) => {
        if (event.persisted) refresh();
    };
    channel?.addEventListener("message", onMessage);
    window.addEventListener("pageshow", onShow);
    return () => {
        window.removeEventListener("pageshow", onShow);
        channel?.close();
    };
}

/** 切换或退出 view-as 后刷新业务数据：客户端页面依赖挂载期请求，必须整页刷新或跳转 */
export function navigateAfterViewAsChange(explicitDestination?: string) {
    if (typeof window === "undefined") return;
    clearAccountScopedSessionStorage();
    if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel(VIEW_AS_CHANNEL_NAME);
        channel.postMessage({ type: "changed", sender: VIEW_AS_TAB_ID });
        channel.close();
    }
    const target = explicitDestination ?? resolveViewAsRedirectPath(window.location.pathname, window.location.search);
    if (target) {
        // view-as 切换后需整页跳转以关闭弹窗并按新身份重新挂载全部客户端页面
        window.location.assign(target);
        return;
    }
    window.location.reload();
}
