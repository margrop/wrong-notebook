#!/usr/bin/env node
/**
 * wrong-notebook 安装包通用启动器（npm、桌面端、飞牛OS 共用）
 *
 * 与 docker-entrypoint.sh 的行为保持一致：
 *   1. 准备数据目录：数据库、配置文件、NextAuth 密钥都放在数据目录，安装目录可以只读
 *   2. 首次运行时复制打包时预置的数据库（含系统标签，不含管理员；服务启动后在日志中打印一次性初始化链接）
 *   3. 每次启动执行 prisma migrate deploy，只做增量迁移，保留已有数据
 *   4. 增量补齐语文系统标签，保留已有标签 ID 和题目关联
 *   5. 在当前进程内启动 Next.js standalone 服务
 *
 * 用法：node launcher.js [--port 3000] [--host 0.0.0.0] [--data-dir 目录]
 * 也可用环境变量 PORT、HOSTNAME、WRONG_NOTEBOOK_HOME 指定。
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const APP_DIR = __dirname;
const DEFAULT_PORT = 3000;

function parseArgs(argv) {
    const opts = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        // 用 indexOf 而不是 split('=', 2)：值本身可能含等号（如 --data-dir=/srv/a=b/data）
        const separator = arg.indexOf('=');
        const key = separator === -1 ? arg : arg.slice(0, separator);
        let value = separator === -1 ? undefined : arg.slice(separator + 1);
        if (key === '--port' || key === '-p' || key === '--host' || key === '-H' || key === '--data-dir' || key === '-d') {
            if (value === undefined) {
                if (i + 1 >= argv.length) throw new Error(`${key} 缺少参数值`);
                value = argv[++i];
            }
            if (!value) throw new Error(`${key} 缺少参数值`);
            if (key === '--port' || key === '-p') opts.port = value;
            else if (key === '--host' || key === '-H') opts.host = value;
            else opts.dataDir = value;
        } else {
            throw new Error(`未知参数：${arg}`);
        }
    }
    if (opts.port !== undefined) {
        if (!/^\d+$/.test(opts.port) || Number(opts.port) < 1 || Number(opts.port) > 65535) {
            throw new Error(`端口必须是 1-65535 的整数，当前为 ${opts.port}`);
        }
    }
    return opts;
}

/** 安装包依赖 Module.registerHooks（Node.js 22.15+），在任何数据库操作前先校验 */
function assertNodeVersion() {
    const Module = require('node:module');
    if (typeof Module.registerHooks !== 'function') {
        throw new Error(`需要 Node.js 22.15 或更高版本（当前 ${process.version}）`);
    }
}

function defaultDataDir() {
    if (process.env.WRONG_NOTEBOOK_HOME) return process.env.WRONG_NOTEBOOK_HOME;
    return path.join(os.homedir(), '.wrong-notebook');
}

function appVersion() {
    try {
        return JSON.parse(fs.readFileSync(path.join(APP_DIR, 'package.json'), 'utf8')).version || 'unknown';
    } catch {
        return 'unknown';
    }
}

/** NextAuth 会话密钥：首次运行随机生成并保存，之后保持不变，避免重启后登录失效 */
function ensureSecret(dataDir) {
    const file = path.join(dataDir, '.nextauth_secret');
    const saved = readTextIfExists(file).trim();
    if (saved) return saved;
    const secret = crypto.randomBytes(32).toString('base64');
    try {
        // wx：文件已存在时失败，不覆盖同时启动的另一个进程刚生成的密钥
        fs.writeFileSync(file, secret, { mode: 0o600, flag: 'wx' });
    } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const other = readTextIfExists(file).trim();
        if (other) return other;
        // 已有的是空文件，直接覆盖
        fs.writeFileSync(file, secret, { mode: 0o600 });
    }
    return secret;
}

function readTextIfExists(file) {
    try {
        return fs.readFileSync(file, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return '';
        throw error;
    }
}

/** Prisma 的 SQLite 地址统一使用正斜杠，Windows 盘符路径也可用 */
function sqliteUrl(file) {
    return `file:${file.split(path.sep).join('/')}`;
}

function runPrisma(args, env) {
    const cli = require.resolve('prisma/build/index.js', { paths: [APP_DIR] });
    const result = spawnSync(process.execPath, [cli, ...args], {
        cwd: APP_DIR,
        env,
        stdio: 'inherit',
        windowsHide: true,
    });
    if (result.error) throw result.error;
    return result.status === 0;
}

/** npm 安装时 Prisma Client 由 postinstall 生成；被 --ignore-scripts 跳过时在这里补生成 */
function ensurePrismaClient(env) {
    let clientDir;
    try {
        clientDir = path.dirname(require.resolve('.prisma/client/index.js', { paths: [APP_DIR] }));
    } catch {
        clientDir = null;
    }
    if (clientDir && fs.existsSync(path.join(clientDir, 'schema.prisma'))) return;
    console.log('[wrong-notebook] 正在生成 Prisma Client...');
    if (!runPrisma(['generate', '--schema', path.join(APP_DIR, 'prisma', 'schema.prisma')], env)) {
        throw new Error('Prisma Client 生成失败，请检查安装目录是否可写');
    }
}

/**
 * Turbopack 把 serverExternalPackages 编译成带哈希的别名（如 @prisma/client-2c3a283f134fdcb6），
 * standalone 用 .next/node_modules 下的符号链接指向真实包。npm 打包会丢弃该目录，
 * 飞牛OS 打包也不接受符号链接，因此安装包不带这些链接，改为在解析失败时去掉哈希后缀再解析。
 */
function installExternalAliasResolver() {
    assertNodeVersion();
    const Module = require('node:module');
    const alias = /^((?:@[^/]+\/)?[^/]+)-[0-9a-f]{16}(\/.*)?$/;
    // 同时作用于 require 和 import（bcryptjs 3 为 ESM，由 import() 加载）
    Module.registerHooks({
        resolve(specifier, context, nextResolve) {
            try {
                return nextResolve(specifier, context);
            } catch (error) {
                const match = alias.exec(specifier);
                if (!match) throw error;
                return nextResolve(match[1] + (match[2] || ''), context);
            }
        },
    });
}

const IGNORED_CACHE_DIR_VALUES = new Set(['true', 'false', '1', '0']);

/**
 * Prisma CLI（find-cache-dir）默认在 cwd 下的 node_modules/.cache/prisma 创建缓存目录；
 * Windows 安装到 Program Files 等只读目录时会报 EPERM，显式指向可写的数据目录。
 */
function resolveCacheEnv(dataDir, baseEnv = process.env) {
    const cacheDir = path.join(dataDir, '.cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    const rawCacheDir = baseEnv.CACHE_DIR;
    const validCacheDir = rawCacheDir && !IGNORED_CACHE_DIR_VALUES.has(rawCacheDir) ? rawCacheDir : cacheDir;
    return {
        CACHE_DIR: validCacheDir,
        XDG_CACHE_HOME: baseEnv.XDG_CACHE_HOME || cacheDir,
    };
}

/**
 * 安装包只保留 .prisma/client 里的一份查询引擎及 @prisma/engines 内的 schema 引擎，
 * 让 Prisma CLI 直接使用它们，避免运行迁移时联网下载或写入只读安装目录的缓存。
 */
function useBundledEngines(env, appDir = APP_DIR) {
    if (!env.PRISMA_QUERY_ENGINE_LIBRARY) {
        try {
            const clientDir = path.dirname(require.resolve('.prisma/client/index.js', { paths: [appDir] }));
            const engine = fs.readdirSync(clientDir).find((name) => /^(lib)?query_engine-.*\.node$/.test(name));
            if (engine) env.PRISMA_QUERY_ENGINE_LIBRARY = path.join(clientDir, engine);
        } catch {
            // npm 安装且尚未生成 Prisma Client 时交给 Prisma 自行查找
        }
    }
    if (!env.PRISMA_SCHEMA_ENGINE_BINARY) {
        try {
            const enginesDir = path.dirname(require.resolve('@prisma/engines/package.json', { paths: [appDir] }));
            const engine = fs.readdirSync(enginesDir).find(
                (name) => name.startsWith('schema-engine-') && !/\.(gz|sha256|sig)$/.test(name),
            );
            if (engine) env.PRISMA_SCHEMA_ENGINE_BINARY = path.join(enginesDir, engine);
        } catch {
            // npm 安装且尚未安装引擎时交给 Prisma 自行查找
        }
    }
}

function prepare(options = {}) {
    assertNodeVersion();
    const dataDir = path.resolve(options.dataDir || defaultDataDir());
    const configDir = path.join(dataDir, 'config');
    fs.mkdirSync(configDir, { recursive: true });

    const cacheEnv = resolveCacheEnv(dataDir);
    const dbFile = path.join(dataDir, 'wrong-notebook.db');
    const version = appVersion();
    const env = {
        ...process.env,
        ...cacheEnv,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        DATABASE_URL: sqliteUrl(dbFile),
        CONFIG_DIR: configDir,
        MEDIA_STORAGE_DRIVER: process.env.MEDIA_STORAGE_DRIVER || 'local',
        MEDIA_LOCAL_DIR: process.env.MEDIA_LOCAL_DIR || path.join(dataDir, 'media'),
        NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET || ensureSecret(dataDir),
        AUTH_TRUST_HOST: process.env.AUTH_TRUST_HOST || 'true',
        PRESERVE_EXISTING_DATA: 'true',
        PRISMA_HIDE_UPDATE_MESSAGE: 'true',
        APP_VERSION: process.env.APP_VERSION || version,
        WRONG_NOTEBOOK_HOME: dataDir,
        // 匿名遥测的部署形态：桌面版、飞牛OS、安卓由各自外层启动器设置，直接运行 npm 包时为 npm
        WN_PLATFORM: process.env.WN_PLATFORM || 'npm',
    };

    ensurePrismaClient(env);
    useBundledEngines(env);

    if (!fs.existsSync(dbFile) || fs.statSync(dbFile).size === 0) {
        const seed = path.join(APP_DIR, 'prisma', 'seed.db');
        if (fs.existsSync(seed)) {
            console.log('[wrong-notebook] 初始化数据库（首次访问需用启动日志中的初始化链接创建管理员）');
            fs.copyFileSync(seed, dbFile);
        }
    }

    console.log('[wrong-notebook] 正在执行数据库迁移...');
    if (!runPrisma(['migrate', 'deploy', '--schema', path.join(APP_DIR, 'prisma', 'schema.prisma')], env)) {
        throw new Error('数据库迁移失败，已停止启动');
    }
    // 增量补齐语文课程与大学年级根节点，保留已有标签和题目关联
    let startupSeeds = ['seed-chinese-primary.js', 'seed-university-grades.js'];
    try {
        const manifestFile = path.join(APP_DIR, 'dist-scripts', 'scripts', 'runtime-scripts.manifest.json');
        if (fs.existsSync(manifestFile)) {
            const parsed = JSON.parse(fs.readFileSync(manifestFile, 'utf-8'));
            if (Array.isArray(parsed.startupSeed) && parsed.startupSeed.length > 0) startupSeeds = parsed.startupSeed;
        }
    } catch { /* fallback to default startupSeeds */ }
    for (const script of startupSeeds) {
        const seeded = spawnSync(process.execPath, [path.join(APP_DIR, 'dist-scripts', 'scripts', script)], {
            cwd: APP_DIR,
            env,
            stdio: 'inherit',
            windowsHide: true,
        });
        if (seeded.error) throw seeded.error;
        if (seeded.status !== 0) throw new Error(`${script} 执行失败，已停止启动`);
    }
    return { dataDir, dbFile, env, version };
}

/** 启动提示：server.js 监听成功前只说明“正在启动”，避免端口被占用时误导用户以为服务已就绪 */
function startupHint(host, port) {
    const shownHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
    return `[wrong-notebook] 正在启动服务，监听地址：http://${shownHost}:${port}`;
}

function start(options = {}) {
    const { dataDir, env, version } = prepare(options);
    const port = String(options.port || process.env.PORT || DEFAULT_PORT);
    const host = options.host || process.env.HOSTNAME || '0.0.0.0';
    Object.assign(process.env, env, { PORT: port, HOSTNAME: host });
    console.log(`[wrong-notebook] v${version} 数据目录：${dataDir}`);
    console.log(startupHint(host, port));
    installExternalAliasResolver();
    // standalone 的 server.js 会切换工作目录到自身所在目录并监听 PORT/HOSTNAME
    require(path.join(APP_DIR, 'server.js'));
}

module.exports = { prepare, start, parseArgs, assertNodeVersion, defaultDataDir, sqliteUrl, ensureSecret, startupHint, resolveCacheEnv, useBundledEngines };

if (require.main === module) {
    try {
        start(parseArgs(process.argv.slice(2)));
    } catch (error) {
        console.error(`[wrong-notebook] 启动失败：${error.message}`);
        process.exit(1);
    }
}
