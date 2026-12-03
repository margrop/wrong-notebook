/**
 * Docker 默认配置测试：
 * compose 不再硬编码弱密钥并带日志轮转，HEALTHCHECK 跟随 PORT，
 * 入口脚本优先采用镜像构建时的 APP_VERSION。
 */
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { spawn, spawnSync } from 'child_process';
import { afterEach, describe, expect, it } from 'vitest';

const root = path.join(__dirname, '../../../../');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

const servers: http.Server[] = [];
const tempDirs: string[] = [];

afterEach(() => {
    for (const server of servers) {
        server.closeAllConnections();
        server.close();
    }
    servers.length = 0;
    for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
    tempDirs.length = 0;
});

function listen(handler: http.RequestListener): Promise<number> {
    const { promise, resolve, reject } = Promise.withResolvers<number>();
    const server = http.createServer(handler);
    servers.push(server);
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        if (!address || typeof address === 'string') reject(new Error('未取得监听端口'));
        else resolve(address.port);
    });
    return promise;
}

function runShell(command: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<{ status: number | null; stderr: string }> {
    const { promise, resolve } = Promise.withResolvers<{ status: number | null; stderr: string }>();
    const child = spawn('sh', ['-c', command], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
    });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    timer.unref();
    child.once('exit', (status) => {
        clearTimeout(timer);
        resolve({ status, stderr });
    });
    return promise;
}

describe('docker compose 默认配置', () => {
    it('不再硬编码默认弱密钥', () => {
        const compose = read('docker-compose.yml');
        expect(compose).not.toContain('your_secret_key');
        expect(compose).toMatch(/NEXTAUTH_SECRET.*留空自动生成/);
    });

    it('配置日志轮转，避免长期运行写满磁盘', () => {
        const compose = read('docker-compose.yml');
        expect(compose).toContain('logging:');
        expect(compose).toContain('max-size: "10m"');
        expect(compose).toContain('max-file: "3"');
    });
});

describe('Dockerfile HEALTHCHECK', () => {
    const healthCommand = (): string => {
        const line = read('Dockerfile').split('\n').find((value) => value.includes('CMD node -e "fetch'));
        if (!line) throw new Error('未找到 HEALTHCHECK 命令');
        return line.trim().slice('CMD '.length);
    };

    it('按 PORT 环境变量探测健康接口', async () => {
        const port = await listen((req, res) => {
            if (req.url === '/api/health') {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ status: 'ok' }));
                return;
            }
            res.writeHead(404);
            res.end();
        });
        const result = await runShell(healthCommand(), { ...process.env, PORT: String(port) }, 5000);
        expect(result.status, result.stderr).toBe(0);
    });

    it('接口不可达时以非零退出', async () => {
        const result = await runShell(healthCommand(), { ...process.env, PORT: '1' }, 5000);
        expect(result.status).toBe(1);
    });
});

describe('docker-entrypoint 版本检测', () => {
    const versionLine = (): string => {
        const line = read('docker-entrypoint.sh').split('\n').find((value) => value.startsWith('CURRENT_VERSION='));
        if (!line) throw new Error('未找到版本检测语句');
        return line;
    };

    function currentVersion(env: Record<string, string | undefined>): string {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wn-version-'));
        tempDirs.push(dir);
        fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '0.0.0' }));
        const result = spawnSync('sh', ['-c', `${versionLine()}\nprintf '%s\\n' "$CURRENT_VERSION"`], {
            cwd: dir,
            encoding: 'utf8',
            env: { ...process.env, ...env },
        });
        expect(result.status).toBe(0);
        return result.stdout.trim();
    }

    it('优先使用构建时注入的 APP_VERSION', () => {
        expect(currentVersion({ APP_VERSION: 'v2026.12.4-1' })).toBe('v2026.12.4-1');
    });

    it('APP_VERSION 为空时回退 package.json 版本', () => {
        const env = { ...process.env };
        delete env.APP_VERSION;
        expect(currentVersion(env)).toBe('0.0.0');
    });
});
