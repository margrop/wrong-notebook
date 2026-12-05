#!/usr/bin/env node
/**
 * 精简 node_modules 中的 Prisma 运行时：
 *   - 查询引擎只保留本平台的一份（.prisma/client 内），删除其他平台和重复的副本
 *   - 删除 Prisma Client 中只用于 Edge / WebAssembly / React Native 的运行时
 * 由 scripts/package/build.mjs（桌面版/飞牛OS/服务端包）与 Dockerfile runner 阶段共用；
 * 迁移只需 schema 引擎，Prisma CLI 用到查询引擎时由 launcher.js / docker-entrypoint.sh
 * 通过 PRISMA_QUERY_ENGINE_LIBRARY 指向保留的那一份。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const isQueryEngine = (name) => /^(lib)?query_engine[-_.]/.test(name);

function dirSize(dir) {
    let total = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) total += dirSize(full);
        else if (entry.isFile()) total += fs.statSync(full).size;
    }
    return total;
}

function rm(target) {
    fs.rmSync(target, { recursive: true, force: true });
}

/** 返回保留的查询引擎文件名；找不到本平台引擎时抛错，避免删掉唯一副本 */
export function prunePrismaRuntime(nodeModules) {
    const native = fs.readdirSync(path.join(nodeModules, '@prisma', 'engines')).find(isQueryEngine);
    if (!native) throw new Error('未找到本平台的 Prisma 查询引擎');
    const before = dirSize(nodeModules);

    const clientDir = path.join(nodeModules, '.prisma', 'client');
    for (const name of fs.readdirSync(clientDir)) {
        if ((isQueryEngine(name) && name !== native) || name.startsWith('query_engine_bg.')) rm(path.join(clientDir, name));
    }
    for (const dir of [path.join(nodeModules, 'prisma'), path.join(nodeModules, '@prisma', 'engines')]) {
        for (const name of fs.readdirSync(dir)) if (isQueryEngine(name)) rm(path.join(dir, name));
    }
    const runtimeDir = path.join(nodeModules, '@prisma', 'client', 'runtime');
    for (const name of fs.readdirSync(runtimeDir)) {
        if (/\.wasm$|^(edge|edge-esm|wasm|react-native)\.(js|d\.ts)$/.test(name)) rm(path.join(runtimeDir, name));
    }
    for (const pkg of ['adapter-libsql', 'driver-adapter-utils']) rm(path.join(nodeModules, '@prisma', pkg));

    if (!fs.existsSync(path.join(clientDir, native))) throw new Error(`.prisma/client 中缺少本平台查询引擎 ${native}`);
    const mb = (bytes) => `${(bytes / 1048576).toFixed(0)}MB`;
    console.log(`[prisma] 精简 node_modules：${mb(before)} → ${mb(dirSize(nodeModules))}，保留 ${native}`);
    return native;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const target = process.argv[2] || path.join(process.cwd(), 'node_modules');
    prunePrismaRuntime(target);
}
