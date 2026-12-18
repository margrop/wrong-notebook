/**
 * 安装包启动器单元测试
 * 覆盖命令行参数解析、SQLite 地址转换和会话密钥生成
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const launcher = require('../../../packaging/runtime/launcher.js') as {
    parseArgs: (argv: string[]) => { port?: string; host?: string; dataDir?: string };
    assertNodeVersion: () => void;
    sqliteUrl: (file: string) => string;
    ensureSecret: (dataDir: string) => string;
    startupHint: (host: string, port: string) => string;
    resolveCacheEnv: (dataDir: string, baseEnv?: Record<string, string | undefined>) => {
        CACHE_DIR: string;
        XDG_CACHE_HOME: string;
    };
    useBundledEngines: (env: Record<string, string | undefined>, appDir?: string) => void;
};
const binSource = path.resolve(__dirname, '../../../packaging/npm/bin/wrong-notebook.js');
const launcherSource = path.resolve(__dirname, '../../../packaging/runtime/launcher.js');

/** npm 发布时 bin 与 launcher.js、package.json 同在包根目录，测试按同样结构搭建临时包 */
function makeBundleBin(): { bin: string; dir: string } {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-bin-'));
    fs.mkdirSync(path.join(dir, 'bin'));
    fs.copyFileSync(binSource, path.join(dir, 'bin', 'wrong-notebook.js'));
    fs.copyFileSync(launcherSource, path.join(dir, 'launcher.js'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'wrong-notebook', version: 'test' }));
    return { bin: path.join(dir, 'bin', 'wrong-notebook.js'), dir };
}

describe('package launcher', () => {
    it('解析长短参数和等号写法', () => {
        expect(launcher.parseArgs(['--port', '8080', '-H', '127.0.0.1', '--data-dir=/srv/data'])).toEqual({
            port: '8080',
            host: '127.0.0.1',
            dataDir: '/srv/data',
        });
        expect(launcher.parseArgs(['-p=3001', '-d', 'data'])).toEqual({ port: '3001', dataDir: 'data' });
    });

    it('参数值中的等号不被截断', () => {
        expect(launcher.parseArgs(['--data-dir=/tmp/a=b/data'])).toEqual({ dataDir: '/tmp/a=b/data' });
    });

    it('未知参数、缺值与非法端口给出明确错误', () => {
        expect(() => launcher.parseArgs(['--verbose'])).toThrow('未知参数：--verbose');
        expect(() => launcher.parseArgs(['start'])).toThrow('未知参数：start');
        expect(() => launcher.parseArgs(['--port'])).toThrow('缺少参数值');
        expect(() => launcher.parseArgs(['--port', '0'])).toThrow('1-65535');
        expect(() => launcher.parseArgs(['--port', '70000'])).toThrow('1-65535');
        expect(() => launcher.parseArgs(['-p=abc'])).toThrow('1-65535');
    });

    it('当前 Node 满足安装包要求', () => {
        expect(() => launcher.assertNodeVersion()).not.toThrow();
    });

    it('CLI 任意位置出现 --help 只打印帮助，不启动服务', () => {
        const bundle = makeBundleBin();
        try {
            for (const argv of [['start', '--help'], ['--port', '8080', '--help']]) {
                const result = spawnSync(process.execPath, [bundle.bin, ...argv], { encoding: 'utf8', timeout: 5000 });
                expect(result.status, argv.join(' ')).toBe(0);
                expect(result.stdout).toContain('用法：');
                expect(result.stdout).toContain('--data-dir');
            }
        } finally {
            fs.rmSync(bundle.dir, { recursive: true, force: true });
        }
    });

    it('CLI 对未知参数与非法端口以非零码退出', () => {
        const bundle = makeBundleBin();
        try {
            const unknown = spawnSync(process.execPath, [bundle.bin, 'start', '--ports', '8080'], { encoding: 'utf8', timeout: 5000 });
            expect(unknown.status).toBe(1);
            expect(unknown.stderr).toContain('未知参数：--ports');

            const badPort = spawnSync(process.execPath, [bundle.bin, 'start', '--port', '70000'], { encoding: 'utf8', timeout: 5000 });
            expect(badPort.status).toBe(1);
            expect(badPort.stderr).toContain('1-65535');
        } finally {
            fs.rmSync(bundle.dir, { recursive: true, force: true });
        }
    });

    it('启动提示只说明正在监听，不宣称服务已就绪', () => {
        expect(launcher.startupHint('0.0.0.0', '3000')).toBe('[wrong-notebook] 正在启动服务，监听地址：http://127.0.0.1:3000');
        expect(launcher.startupHint('::', '8080')).toContain('127.0.0.1:8080');
        expect(launcher.startupHint('localhost', '3000')).toContain('localhost:3000');
        expect(launcher.startupHint('0.0.0.0', '3000')).not.toContain('访问地址');
    });

    it('SQLite 地址使用正斜杠', () => {
        const file = ['data', 'wrong-notebook.db'].join(path.sep);
        expect(launcher.sqliteUrl(file)).toBe('file:data/wrong-notebook.db');
    });

    it('会话密钥首次生成后保持不变，空文件会被重新生成', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-secret-'));
        try {
            const first = launcher.ensureSecret(dir);
            expect(first).toMatch(/^[A-Za-z0-9+/]{43}=$/);
            expect(launcher.ensureSecret(dir)).toBe(first);

            fs.writeFileSync(path.join(dir, '.nextauth_secret'), '');
            const regenerated = launcher.ensureSecret(dir);
            expect(regenerated).not.toBe('');
            expect(fs.readFileSync(path.join(dir, '.nextauth_secret'), 'utf8')).toBe(regenerated);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('npm 打包文件列表包含启动时同步语文标签所需的 dist-scripts', () => {
        const buildScript = fs.readFileSync(path.resolve(__dirname, '../../../scripts/package/build.mjs'), 'utf8');
        const match = /files:\s*\[([^\]]+)\]/.exec(buildScript);
        expect(match?.[1]).toContain("'dist-scripts'");
    });

    it('将 Prisma 缓存目录指向可写数据目录，避免只读安装目录报 EPERM', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-cache-'));
        try {
            const cacheEnv = launcher.resolveCacheEnv(dir, {});
            const expectedCacheDir = path.join(dir, '.cache');
            expect(cacheEnv.CACHE_DIR).toBe(expectedCacheDir);
            expect(cacheEnv.XDG_CACHE_HOME).toBe(expectedCacheDir);
            expect(fs.existsSync(expectedCacheDir)).toBe(true);

            // find-cache-dir 会忽略 true/false/1/0 并回退到只读 cwd，需兜底为数据目录
            expect(launcher.resolveCacheEnv(dir, { CACHE_DIR: 'true' }).CACHE_DIR).toBe(expectedCacheDir);
            expect(launcher.resolveCacheEnv(dir, { CACHE_DIR: '1' }).CACHE_DIR).toBe(expectedCacheDir);

            // 显式指定有效路径时保持用户配置
            const custom = launcher.resolveCacheEnv(dir, {
                CACHE_DIR: '/custom/cache',
                XDG_CACHE_HOME: '/custom/xdg',
            });
            expect(custom).toEqual({ CACHE_DIR: '/custom/cache', XDG_CACHE_HOME: '/custom/xdg' });
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    it('自动绑定随包附带的 Prisma 查询引擎与 schema 引擎', () => {
        const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-engines-'));
        try {
            const clientDir = path.join(appDir, 'node_modules', '.prisma', 'client');
            const enginesDir = path.join(appDir, 'node_modules', '@prisma', 'engines');
            fs.mkdirSync(clientDir, { recursive: true });
            fs.mkdirSync(enginesDir, { recursive: true });
            fs.writeFileSync(path.join(clientDir, 'index.js'), 'module.exports = {};');
            fs.writeFileSync(path.join(clientDir, 'query_engine-windows.dll.node'), '');
            fs.writeFileSync(path.join(enginesDir, 'package.json'), JSON.stringify({ name: '@prisma/engines' }));
            fs.writeFileSync(path.join(enginesDir, 'schema-engine-windows.exe'), '');

            const env: Record<string, string | undefined> = {};
            launcher.useBundledEngines(env, appDir);
            expect(env.PRISMA_QUERY_ENGINE_LIBRARY).toBe(path.join(clientDir, 'query_engine-windows.dll.node'));
            expect(env.PRISMA_SCHEMA_ENGINE_BINARY).toBe(path.join(enginesDir, 'schema-engine-windows.exe'));

            // 已显式配置时不覆盖
            const preset: Record<string, string | undefined> = {
                PRISMA_QUERY_ENGINE_LIBRARY: '/custom/query.node',
                PRISMA_SCHEMA_ENGINE_BINARY: '/custom/schema-engine',
            };
            launcher.useBundledEngines(preset, appDir);
            expect(preset.PRISMA_QUERY_ENGINE_LIBRARY).toBe('/custom/query.node');
            expect(preset.PRISMA_SCHEMA_ENGINE_BINARY).toBe('/custom/schema-engine');
        } finally {
            fs.rmSync(appDir, { recursive: true, force: true });
        }
    });
});
