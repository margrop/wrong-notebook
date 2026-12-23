import "server-only";

import http from 'node:http';
import { bootstrap } from 'global-agent';
import { EnvHttpProxyAgent, setGlobalDispatcher } from 'undici';
import { createLogger } from './logger';

const logger = createLogger('proxy');

// Undici 仅在整个值为 * 时才跳过全部代理，IPv6 主机名包含方括号。
function directHosts(...values: (string | undefined)[]): string {
    const hosts = new Set(['localhost', '127.0.0.1', '[::1]']);
    for (const value of values) {
        for (const host of value?.split(/[,\s]+/) ?? []) {
            if (host === '*') return '*';
            if (host && host !== '::1') hosts.add(host);
        }
    }
    return [...hosts].join(',');
}

export function setupGlobalProxy() {
    const httpProxy = process.env.http_proxy || process.env.HTTP_PROXY;
    const httpsProxy = process.env.https_proxy || process.env.HTTPS_PROXY;
    const allProxy = process.env.all_proxy || process.env.ALL_PROXY;

    const targetHttpProxy = httpProxy || allProxy;
    const targetHttpsProxy = httpsProxy || allProxy;

    if (!targetHttpProxy && !targetHttpsProxy) return;

    const noProxy = directHosts(process.env.no_proxy || process.env.NO_PROXY);
    const legacyNoProxy = directHosts(noProxy, process.env.GLOBAL_AGENT_NO_PROXY);
    try {
        // 新版 Node 能正确解析原生 HTTP 请求中的 IPv6 字面量。此调用会重置 fetch，须先执行。
        if (typeof http.setGlobalProxyFromEnv === 'function') {
            http.setGlobalProxyFromEnv({
                NODE_ENV: process.env.NODE_ENV,
                HTTP_PROXY: targetHttpProxy,
                HTTPS_PROXY: targetHttpsProxy,
                NO_PROXY: legacyNoProxy === '*' ? '*' : legacyNoProxy + ',::1',
            });
        } else {
            // 兼容不提供原生代理配置的 Node 版本。
            if (targetHttpProxy) process.env.GLOBAL_AGENT_HTTP_PROXY = targetHttpProxy;
            if (targetHttpsProxy) process.env.GLOBAL_AGENT_HTTPS_PROXY = targetHttpsProxy;
            process.env.GLOBAL_AGENT_NO_PROXY = legacyNoProxy;
            bootstrap();
        }
    } catch (error) {
        logger.error({ error }, 'Failed to initialize HTTP proxy');
    }

    try {
        // 保留原有单代理回退行为，同时允许本机 AI 服务直连。
        setGlobalDispatcher(new EnvHttpProxyAgent({
            httpProxy: targetHttpProxy || targetHttpsProxy,
            httpsProxy: targetHttpsProxy || targetHttpProxy,
            noProxy,
        }));
    } catch (error) {
        logger.error({ error }, 'Failed to set global Undici dispatcher');
    }
}
