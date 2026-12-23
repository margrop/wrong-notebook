/**
 * 全局代理配置单元测试
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const { bootstrap, setGlobalDispatcher } = vi.hoisted(() => ({ bootstrap: vi.fn(), setGlobalDispatcher: vi.fn() }));

const http = vi.hoisted(() => ({ setGlobalProxyFromEnv: undefined as undefined | ReturnType<typeof vi.fn> }));
vi.mock('node:http', () => ({ default: http }));
vi.mock('global-agent', () => ({ bootstrap }));
vi.mock('undici', () => ({
    EnvHttpProxyAgent: vi.fn(function EnvHttpProxyAgent(this: object, options: object) {
        Object.assign(this, options);
    }),
    setGlobalDispatcher,
}));

import { setupGlobalProxy } from '@/lib/global-proxy';

const PROXY_KEYS = [
    'http_proxy', 'HTTP_PROXY', 'https_proxy', 'HTTPS_PROXY', 'all_proxy', 'ALL_PROXY',
    'no_proxy', 'NO_PROXY', 'GLOBAL_AGENT_NO_PROXY',
    'GLOBAL_AGENT_HTTP_PROXY', 'GLOBAL_AGENT_HTTPS_PROXY',
];
const originalEnv = { ...process.env };

describe('setupGlobalProxy', () => {
    beforeEach(() => {
        for (const key of PROXY_KEYS) delete process.env[key];
        http.setGlobalProxyFromEnv = undefined;
        bootstrap.mockClear();
        setGlobalDispatcher.mockClear();
        delete (globalThis as { GLOBAL_AGENT?: unknown }).GLOBAL_AGENT;
    });

    afterEach(() => {
        process.env = { ...originalEnv };
    });

    it('未配置代理时不做任何改动', () => {
        setupGlobalProxy();
        expect(bootstrap).not.toHaveBeenCalled();
        expect(setGlobalDispatcher).not.toHaveBeenCalled();
    });

    it('配置代理后设置 fetch 代理并初始化 global-agent', () => {
        process.env.HTTPS_PROXY = 'http://proxy.example:8080';
        setupGlobalProxy();
        expect(setGlobalDispatcher).toHaveBeenCalledWith(expect.objectContaining({
            httpProxy: 'http://proxy.example:8080',
            httpsProxy: 'http://proxy.example:8080',
            noProxy: 'localhost,127.0.0.1,[::1]',
        }));
        expect(process.env.GLOBAL_AGENT_HTTPS_PROXY).toBe('http://proxy.example:8080');
        expect(bootstrap).toHaveBeenCalledTimes(1);
        // 预先写入 GLOBAL_AGENT 会让 bootstrap 跳过初始化
        expect((globalThis as { GLOBAL_AGENT?: unknown }).GLOBAL_AGENT).toBeUndefined();
    });

    it('ALL_PROXY 同时作为 HTTP 和 HTTPS 代理', () => {
        process.env.ALL_PROXY = 'http://all.example:1080';
        setupGlobalProxy();
        expect(process.env.GLOBAL_AGENT_HTTP_PROXY).toBe('http://all.example:1080');
        expect(process.env.GLOBAL_AGENT_HTTPS_PROXY).toBe('http://all.example:1080');
    });

    it('分别使用协议代理并为两个客户端保留直连规则', () => {
        process.env.HTTP_PROXY = 'http://one.example:8080';
        process.env.HTTPS_PROXY = 'http://two.example:8080';
        process.env.NO_PROXY = 'localhost,::1, .internal ai.lan:11434';
        process.env.GLOBAL_AGENT_NO_PROXY = 'legacy.lan';
        setupGlobalProxy();
        const noProxy = 'localhost,127.0.0.1,[::1],.internal,ai.lan:11434';
        expect(setGlobalDispatcher).toHaveBeenCalledWith(expect.objectContaining({
            httpProxy: process.env.HTTP_PROXY, httpsProxy: process.env.HTTPS_PROXY, noProxy,
        }));
        expect(process.env.GLOBAL_AGENT_NO_PROXY).toBe(noProxy + ',legacy.lan');
    });

    it('优先使用小写 no_proxy，通配符允许全部直连', () => {
        process.env.ALL_PROXY = 'http://all.example:1080';
        process.env.NO_PROXY = 'other.lan';
        process.env.no_proxy = '*';
        setupGlobalProxy();
        expect(setGlobalDispatcher).toHaveBeenCalledWith(expect.objectContaining({ noProxy: '*' }));
        expect(process.env.GLOBAL_AGENT_NO_PROXY).toBe('*');
    });

    it('优先配置原生 HTTP 代理，随后设置 fetch 调度器', () => {
        http.setGlobalProxyFromEnv = vi.fn();
        process.env.ALL_PROXY = 'http://all.example:1080';
        setupGlobalProxy();
        expect(http.setGlobalProxyFromEnv).toHaveBeenCalledWith({
            NODE_ENV: process.env.NODE_ENV,
            HTTP_PROXY: process.env.ALL_PROXY,
            HTTPS_PROXY: process.env.ALL_PROXY,
            NO_PROXY: 'localhost,127.0.0.1,[::1],::1',
        });
        expect(http.setGlobalProxyFromEnv).toHaveBeenCalledBefore(setGlobalDispatcher);
        expect(bootstrap).not.toHaveBeenCalled();
    });
});
