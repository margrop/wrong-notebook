/**
 * 内置 HTTPS 代理集成测试：
 * 覆盖 GET/POST 正常转发、Node 请求体读完后的 close 不误杀代理、
 * X-Forwarded-* 头与默认非特权监听端口。
 */
import fs from 'fs';
import http from 'http';
import https from 'https';
import net from 'net';
import os from 'os';
import path from 'path';
import { spawn, spawnSync, type ChildProcess } from 'child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = path.join(__dirname, '../../../https-server.js');

const children: ChildProcess[] = [];
const servers: (http.Server | net.Server)[] = [];
const tempDirs: string[] = [];
let certDir: string;
let certPem: string;
let receivedHeaders: http.IncomingHttpHeaders[] = [];

function stopChild(child: ChildProcess): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<void>();
    if (child.exitCode !== null) {
        resolve();
        return promise;
    }
    child.once('exit', () => resolve());
    child.kill('SIGKILL');
    return promise;
}

afterEach(async () => {
    await Promise.all(children.map((child) => stopChild(child)));
    children.length = 0;
    for (const server of servers) {
        if (server instanceof http.Server) server.closeAllConnections();
        server.close();
    }
    servers.length = 0;
    for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
    tempDirs.length = 0;
});

beforeEach(() => {
    certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wn-https-cert-'));
    tempDirs.push(certDir);
    const result = spawnSync('openssl', [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
        '-keyout', path.join(certDir, 'key.pem'),
        '-days', '1', '-subj', '/CN=localhost',
        '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    certPem = result.stdout;
    fs.writeFileSync(path.join(certDir, 'cert.pem'), certPem, 'utf8');
    receivedHeaders = [];
});

function listenHttp(handler: http.RequestListener): Promise<number> {
    const { promise, resolve, reject } = Promise.withResolvers<number>();
    const server = http.createServer(handler);
    servers.push(server);
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (!address || typeof address === 'string') reject(new Error('未取得 HTTP 端口'));
        else resolve(address.port);
    });
    return promise;
}

function startProxy(env: Record<string, string | undefined>): Promise<number> {
    const { promise, resolve, reject } = Promise.withResolvers<number>();
    const child = spawn(process.execPath, [script], {
        env: { ...process.env, CERT_DIR: certDir, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.push(child);
    let output = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
        output += chunk.toString();
        const match = /HTTPS 服务器已启动，监听端口 (\d+)/.exec(output);
        if (match) resolve(Number(match[1]));
    });
    child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
    });
    child.once('exit', (code) => reject(new Error(`HTTPS 代理提前退出：${code} ${stderr}`)));
    return promise;
}

function requestHttps(port: number, request: { path: string; method?: string; body?: string }): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }> {
    const { promise, resolve, reject } = Promise.withResolvers<{ status: number; body: string; headers: http.IncomingHttpHeaders }>();
    const req = https.request({
        host: '127.0.0.1',
        port,
        path: request.path,
        method: request.method ?? 'GET',
        ca: certPem,
        headers: request.body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(request.body) } : {},
    }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
            body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
    });
    req.once('error', reject);
    if (request.body) req.write(request.body);
    req.end();
    return promise;
}

describe('https-server.js', () => {
    it('正常转发 GET 并补上 X-Forwarded-Proto/For', async () => {
        const httpPort = await listenHttp((req, res) => {
            receivedHeaders.push(req.headers);
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ status: 'ok', url: req.url }));
        });
        const httpsPort = await startProxy({ PORT: String(httpPort), HTTPS_PORT: '8443' });

        const response = await requestHttps(httpsPort, { path: '/api/health' });
        expect(response.status).toBe(200);
        expect(JSON.parse(response.body)).toEqual({ status: 'ok', url: '/api/health' });
        expect(receivedHeaders).toHaveLength(1);
        expect(receivedHeaders[0]['x-forwarded-proto']).toBe('https');
        expect(receivedHeaders[0]['x-forwarded-for']).toContain('127.0.0.1');
    });

    it('POST 请求体读完后仍等待后端响应，不返回 502', async () => {
        const httpPort = await listenHttp((req, res) => {
            receivedHeaders.push(req.headers);
            let body = '';
            req.setEncoding('utf8');
            req.on('data', (chunk) => {
                body += chunk;
            });
            req.on('end', () => {
                // 真实延时用于复现 Node 在请求体读完触发 close 的竞态：后端必须晚于 close 才响应
                setTimeout(() => {
                    res.writeHead(200, { 'content-type': 'application/json' });
                    res.end(JSON.stringify({ echo: body }));
                }, 200);
            });
        });
        const httpsPort = await startProxy({ PORT: String(httpPort), HTTPS_PORT: '8443' });

        const payload = JSON.stringify({ question: '2+3=?' });
        const response = await requestHttps(httpsPort, { path: '/grade', method: 'POST', body: payload });
        expect(response.status).toBe(200);
        expect(JSON.parse(response.body)).toEqual({ echo: payload });
    });

    it('默认监听非特权端口 8443，非 root 启动不再 EACCES', async () => {
        const httpPort = await listenHttp((req, res) => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ status: 'ok' }));
        });
        const httpsPort = await startProxy({ PORT: String(httpPort) });
        expect(httpsPort).toBe(8443);
        expect((await requestHttps(httpsPort, { path: '/api/health' })).status).toBe(200);
    });
});
