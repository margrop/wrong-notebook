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

function runShell(command: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<{ status: number | null; stdout: string; stderr: string }> {
    const { promise, resolve } = Promise.withResolvers<{ status: number | null; stdout: string; stderr: string }>();
    const child = spawn('sh', ['-c', command], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
    });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    timer.unref();
    child.once('exit', (status) => {
        clearTimeout(timer);
        resolve({ status, stdout, stderr });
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

describe('docker-entrypoint 自签名证书', () => {
    // 取出脚本中的证书生成块（CERT_CN 起，到内层 fi 止），按实际脚本内容执行，避免测试复制逻辑
    const certBlock = (): string => {
        const lines = read('docker-entrypoint.sh').split('\n');
        const start = lines.findIndex((line) => line.trim().startsWith('CERT_CN='));
        if (start === -1) throw new Error('未找到证书生成块');
        const warning = lines.findIndex((line, index) => index > start && line.includes('证书生成失败'));
        if (warning === -1) throw new Error('未找到证书失败警告');
        const end = lines.findIndex((line, index) => index > warning && line.trim() === 'fi');
        if (end === -1) throw new Error('未找到证书生成块结尾');
        return lines.slice(start, end + 1).join('\n');
    };

    async function generateCert(domain: string, days?: string): Promise<{ status: number | null; stdout: string; stderr: string; certFile: string }> {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wn-cert-'));
        tempDirs.push(dir);
        const certFile = path.join(dir, 'cert.pem');
        const keyFile = path.join(dir, 'key.pem');
        const command = `set -e
own() { :; }
CERT_FILE="${certFile}"
KEY_FILE="${keyFile}"
${certBlock()}
`;
        const result = await runShell(command, { ...process.env, CERT_DOMAIN: domain, ...(days && { CERT_DAYS: days }) }, 10000);
        return { ...result, certFile };
    }

    function certText(certFile: string): string {
        const result = spawnSync('openssl', ['x509', '-in', certFile, '-noout', '-text'], { encoding: 'utf8' });
        expect(result.status).toBe(0);
        return result.stdout;
    }

    it('为 IP 地址生成带 SAN 的自签名证书', async () => {
        const result = await generateCert('192.168.1.100');
        expect(result.status, result.stderr).toBe(0);
        const text = certText(result.certFile);
        expect(text).toContain('IP Address:192.168.1.100');
        expect(text).toContain('DNS:localhost');
        expect(text).toContain('IP Address:127.0.0.1');
    });

    it('为域名生成 DNS SAN 的自签名证书', async () => {
        const result = await generateCert('notebook.example.com');
        expect(result.status, result.stderr).toBe(0);
        const text = certText(result.certFile);
        expect(text).toContain('DNS:notebook.example.com');
        expect(text).toContain('IP Address:127.0.0.1');
    });

    it('默认有效期兼容 Apple 设备（不超过 825 天）', async () => {
        const result = await generateCert('192.168.1.100');
        expect(result.status, result.stderr).toBe(0);
        const dates = spawnSync('openssl', ['x509', '-in', result.certFile, '-noout', '-startdate', '-enddate'], { encoding: 'utf8' });
        expect(dates.status).toBe(0);
        const values = dates.stdout.split('\n').filter(Boolean).map((line) => Date.parse(line.replace(/^(notBefore|notAfter)=/, '')));
        expect(values).toHaveLength(2);
        const [start, end] = values;
        const days = Math.round((end - start) / 86400000);
        expect(days).toBeGreaterThan(800);
        expect(days).toBeLessThanOrEqual(825);
    });

    it('openssl 失败时打印降级警告而不被 set -e 中止', async () => {
        const result = await generateCert('192.168.1.100', 'not-a-number');
        expect(result.status, result.stderr).toBe(0);
        expect(result.stdout).toContain('证书生成失败');
    });
});

describe('docker 镜像配置目录与凭据', () => {
    it('最终镜像只创建空 /app/config，不复制本机 config 目录', () => {
        const dockerfile = read('Dockerfile');
        expect(dockerfile).not.toMatch(/COPY[^\n]*config\s+\.\/config/);
        expect(dockerfile).toContain('mkdir -p /app/data /app/config');
        expect(dockerfile).toContain('chown -R nextjs:nodejs /app/data /app/config');
    });

    it('.dockerignore 忽略整个 config 目录', () => {
        const ignore = read('.dockerignore');
        expect(ignore).toMatch(/^config\/$/m);
        expect(ignore).not.toContain('config/app-config.json');
        expect(ignore).not.toContain('config/minimax-code.json');
    });

    it('.dockerignore 保留镜像单元测试所需的配置文件与文档', () => {
        const ignore = read('.dockerignore');
        expect(ignore).not.toMatch(/^\.dockerignore$/m);
        expect(ignore).toContain('!docker-compose.yml');
        expect(ignore).toContain('!docker-compose.https.yml');
        expect(ignore).toContain('!doc/HTTPS_SETUP.md');
        expect(ignore).toContain('!packaging/android/app/src/main/AndroidManifest.xml');
        expect(ignore).toContain('!packaging/android/app/src/main/assets/bridge.js');
        expect(ignore).toContain('!packaging/android/app/src/main/java/com/margrop/wrongnotebook/FileChooserMode.java');
        expect(ignore).toContain('!packaging/android/app/src/main/java/com/margrop/wrongnotebook/LocalServer.java');
        expect(ignore).toContain('!packaging/android/app/src/main/java/com/margrop/wrongnotebook/MainActivity.java');
        expect(ignore).toContain('!packaging/android/app/src/main/res/layout/activity_main.xml');
        expect(ignore).toContain('!packaging/android/app/src/main/res/layout/activity_setup.xml');
        expect(ignore).toContain('!packaging/android/app/src/main/res/values/strings.xml');
        expect(ignore).toContain('!packaging/android/app/src/main/res/values-night/colors.xml');
        expect(ignore).toContain('!packaging/android/app/src/main/res/values-night/themes.xml');
        expect(ignore).toContain('!packaging/android/app/src/main/res/values-night-v35/themes.xml');
        expect(ignore).toContain('!packaging/android/app/src/main/res/values-zh/strings.xml');
        expect(ignore).toContain('!packaging/android/app/src/main/res/xml/network_security_config.xml');
        expect(ignore).toContain('!packaging/android/app/src/standalone/res/xml/network_security_config.xml');
    });

    it('单元测试引用的 packaging/android 文件均未被 .dockerignore 排除', () => {
        const ignoreLines = new Set(read('.dockerignore').split('\n').map((line) => line.trim()));
        const testDir = path.join(root, 'src/__tests__/unit');
        const refs = new Set<string>();
        for (const entry of fs.readdirSync(testDir)) {
            if (!entry.endsWith('.ts') && !entry.endsWith('.tsx')) continue;
            const content = fs.readFileSync(path.join(testDir, entry), 'utf8');
            for (const match of content.matchAll(/packaging\/android\/[A-Za-z0-9_./-]+/g)) {
                refs.add(match[0]);
            }
        }
        expect(refs.size).toBeGreaterThan(0);
        for (const rel of refs) {
            expect(ignoreLines.has(`!${rel}`), `.dockerignore 漏放行 ${rel}`).toBe(true);
        }
    });

    it('docker-compose.https.yml 无弱密钥、无 version 字段并带日志轮转', () => {
        const compose = read('docker-compose.https.yml');
        expect(compose).not.toMatch(/^version:/m);
        expect(compose).not.toContain('your_secret_key');
        expect(compose).toContain('logging:');
        expect(compose).toContain('max-size: "10m"');
        expect(compose).toContain('max-file: "3"');
        expect(compose).toContain('"443:8443"');
    });

    it('HTTPS 文档示例不含硬编码弱密钥', () => {
        expect(read('doc/HTTPS_SETUP.md')).not.toContain('your_secret_key');
    });
});

describe('docker-entrypoint 迁移与种子以运行用户执行', () => {
    // 取出 as_user/write_marker 两个 helper 的实际脚本内容，按真实定义执行
    const helpers = (): string => {
        const lines = read('docker-entrypoint.sh').split('\n');
        const start = lines.findIndex((line) => line.trim() === 'as_user() {');
        if (start === -1) throw new Error('未找到 as_user');
        const marker = lines.findIndex((line, index) => index > start && line.trim() === 'write_marker() {');
        if (marker === -1) throw new Error('未找到 write_marker');
        const end = lines.findIndex((line, index) => index > marker && line.trim() === '}');
        if (end === -1) throw new Error('未找到 write_marker 结尾');
        return lines.slice(start, end + 1).join('\n');
    };

    async function runHelpers(runAs: string): Promise<{ status: number | null; stdout: string; stderr: string; versionFile: string; touchFile: string }> {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wn-entrypoint-'));
        tempDirs.push(dir);
        const versionFile = path.join(dir, '.app_version');
        const touchFile = path.join(dir, '.seed_completed');
        const command = `set -e
RUN_AS="${runAs}"
${helpers()}
as_user touch "${touchFile}"
write_marker "${versionFile}" "v2026.12.4-1"
`;
        const result = await runShell(command, { ...process.env }, 5000);
        return { ...result, versionFile, touchFile };
    }

    it('root 启动时经降权前缀执行命令并写入标记', async () => {
        const result = await runHelpers('env');
        expect(result.status, result.stderr).toBe(0);
        expect(fs.existsSync(result.touchFile)).toBe(true);
        expect(fs.readFileSync(result.versionFile, 'utf8')).toBe('v2026.12.4-1\n');
    });

    it('非 root 启动时直接执行命令并写入标记', async () => {
        const result = await runHelpers('');
        expect(result.status, result.stderr).toBe(0);
        expect(fs.existsSync(result.touchFile)).toBe(true);
        expect(fs.readFileSync(result.versionFile, 'utf8')).toBe('v2026.12.4-1\n');
    });

    it('迁移与种子脚本均经 as_user 执行', () => {
        const script = read('docker-entrypoint.sh');
        for (const command of [
            'as_user $PRISMA_BIN migrate deploy',
            'as_user node "$SEED_ADMIN_SCRIPT"',
            'as_user node "$REBUILD_TAGS_SCRIPT"',
            'as_user node "$SEED_CHINESE_TAGS_SCRIPT"',
            'as_user node "$SEED_UNIVERSITY_GRADES_SCRIPT"',
        ]) {
            expect(script).toContain(command);
        }
    });

    it('数据目录标记由 write_marker 写入，不再由 root 直接重定向', () => {
        const script = read('docker-entrypoint.sh');
        expect(script).toContain('write_marker "$VERSION_FILE" "$CURRENT_VERSION"');
        expect(script).not.toContain('echo "$CURRENT_VERSION" > "$VERSION_FILE"');
        expect(script).not.toMatch(/^\s*touch "\$SEED_MARKER"/m);
        expect(script).toContain('as_user touch "$SEED_MARKER"');
    });
});
