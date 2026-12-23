import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { getGlobalDispatcher, setGlobalDispatcher } from 'undici';
import { expect, it, vi } from 'vitest';
import { setupGlobalProxy } from '@/lib/global-proxy';

// 只测试真实 fetch 的路由，不替换测试进程的原生 http 模块。
vi.mock('global-agent', () => ({ bootstrap: vi.fn() }));

it('本机 AI 请求直连，外部请求仍到达代理', async () => {
    const original = getGlobalDispatcher();
    const app = http.createServer((_, res) => res.end('local'));
    const proxy = http.createServer();
    const requests: string[] = [];
    proxy.on('connect', (req, socket) => {
        requests.push(req.url ?? '');
        socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    });
    try {
        if (typeof http.setGlobalProxyFromEnv === 'function') {
            vi.spyOn(http, 'setGlobalProxyFromEnv').mockReturnValue(() => {});
        }
        for (const server of [app, proxy]) {
            server.listen(0, '127.0.0.1');
            await once(server, 'listening');
        }
        const address = (server: http.Server) => 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
        vi.stubEnv('no_proxy', 'ai.example');
        vi.stubEnv('http_proxy', address(proxy));
        vi.stubEnv('https_proxy', address(proxy));
        setupGlobalProxy();

        const res = await fetch(address(app) + '/v1/chat/completions', { method: 'POST' });
        expect(await res.text()).toBe('local');
        expect(requests).toEqual([]);
        await expect(fetch('https://external.invalid/')).rejects.toThrow();
        expect(requests).toEqual(['external.invalid:443']);
    } finally {
        const dispatcher = getGlobalDispatcher();
        setGlobalDispatcher(original);
        if (dispatcher !== original) await dispatcher.close();
        app.close();
        proxy.close();
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    }
});
