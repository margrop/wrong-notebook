/**
 * 桌面端打包与界面文案单元测试
 * 覆盖安装包解包目录校验、中文/英文文案切换，避免英文系统出现中文弹窗
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { afterEach, describe, expect, it } from 'vitest';
import { syncNativeImgPackages, verifyDesktopOutput } from '../../../scripts/package/build.mjs';

const require = createRequire(import.meta.url);
const localeText = require('../../../packaging/desktop/locale-text.js') as {
    resolveLocale: (locale: string) => 'zh' | 'en';
    desktopText: (locale: string) => Record<string, unknown>;
};

const SERVER_REQUIRED = [
    'launcher.js',
    'server.js',
    '.next/BUILD_ID',
    'node_modules/.prisma/client/index.js',
    'node_modules/@img/sharp-linux-x64/lib/sharp-linux-x64.node',
    'prisma/seed.db',
    'dist-scripts/scripts/seed-chinese-primary.js',
    'dist-scripts/scripts/seed-university-grades.js',
];

const WIN_SERVER_REQUIRED = [
    'launcher.js',
    'server.js',
    '.next/BUILD_ID',
    'node_modules/.prisma/client/index.js',
    'node_modules/@img/sharp-win32-x64/lib/sharp-win32-x64-0.35.6.node',
    'node_modules/@img/sharp-win32-x64/lib/libvips-42.dll',
    'prisma/seed.db',
    'dist-scripts/scripts/seed-chinese-primary.js',
    'dist-scripts/scripts/seed-university-grades.js',
];

const DESKTOP_DIR = path.join(process.cwd(), 'packaging', 'desktop');
const desktopPkg = JSON.parse(fs.readFileSync(path.join(DESKTOP_DIR, 'package.json'), 'utf8')) as {
    build: {
        files?: string[];
        extraResources?: unknown;
        mac?: { identity?: unknown; hardenedRuntime?: unknown; sign?: { identity?: string; hardenedRuntime?: boolean } };
        toolsets?: { nsis?: string };
        fileOptions: { files: string[]; extraResources: Array<{ from: string; to: string }> };
    };
};
const APP_REQUIRED = desktopPkg.build.fileOptions.files;

/** 收集桌面壳 JS 文件通过相对路径 require 的本地模块 */
function collectLocalRequires(entryFile: string, visited = new Set<string>()): string[] {
    if (visited.has(entryFile)) return [];
    visited.add(entryFile);
    const source = fs.readFileSync(path.join(DESKTOP_DIR, entryFile), 'utf8');
    const deps: string[] = [];
    for (const match of source.matchAll(/require\(\s*['"](\.\/[^'"]+)['"]\s*\)/g)) {
        const rel = match[1].replace(/^\.\//, '');
        const file = rel.endsWith('.js') ? rel : `${rel}.js`;
        deps.push(file, ...collectLocalRequires(file, visited));
    }
    return Array.from(new Set(deps));
}

const tempDirs: string[] = [];

function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-verify-'));
    tempDirs.push(dir);
    return dir;
}

function populateDir(root: string, files: string[]): void {
    fs.mkdirSync(root, { recursive: true });
    for (const file of files) {
        const full = path.join(root, file);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, '');
    }
}

afterEach(() => {
    for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('desktop package output', () => {
    it('缺少 electron-builder 解包目录时抛错而不是静默跳过', () => {
        const release = makeTempDir();
        expect(() => verifyDesktopOutput(release)).toThrow('未找到 electron-builder 解包目录');
    });

    it('解包目录内桌面壳与服务端必需文件齐全时通过', () => {
        const release = makeTempDir();
        populateDir(path.join(release, 'resources', 'server'), SERVER_REQUIRED);
        populateDir(path.join(release, 'resources', 'app'), APP_REQUIRED);
        expect(() => verifyDesktopOutput(release, 'linux')).not.toThrow();
    });

    it('Windows 解包目录缺少 sharp libvips DLL 时抛错，齐全时通过', () => {
        const releaseMissingDll = makeTempDir();
        populateDir(
            path.join(releaseMissingDll, 'resources', 'server'),
            WIN_SERVER_REQUIRED.filter((file) => !file.endsWith('.dll')),
        );
        populateDir(path.join(releaseMissingDll, 'resources', 'app'), APP_REQUIRED);
        expect(() => verifyDesktopOutput(releaseMissingDll, 'win32')).toThrow('libvips*.dll');

        const releaseComplete = makeTempDir();
        populateDir(path.join(releaseComplete, 'resources', 'server'), WIN_SERVER_REQUIRED);
        populateDir(path.join(releaseComplete, 'resources', 'app'), APP_REQUIRED);
        expect(() => verifyDesktopOutput(releaseComplete, 'win32')).not.toThrow();
    });

    it('syncNativeImgPackages 完整复制 @img 下的动态库，补全 standalone 遗漏的 DLL', () => {
        const root = makeTempDir();
        const srcModules = path.join(root, 'src-node_modules');
        const destModules = path.join(root, 'dest-node_modules');
        populateDir(srcModules, [
            '@img/sharp-win32-x64/index.cjs',
            '@img/sharp-win32-x64/lib/sharp-win32-x64-0.35.6.node',
            '@img/sharp-win32-x64/lib/libvips-42.dll',
            '@img/sharp-win32-x64/lib/libvips-cpp-8.18.8.dll',
            '@img/sharp-win32-x64/lib/glib-2.0/schemas/gschemas.compiled',
        ]);
        populateDir(destModules, [
            '@img/sharp-win32-x64/lib/sharp-win32-x64-0.35.6.node',
        ]);

        expect(syncNativeImgPackages(srcModules, destModules)).toBe(true);
        expect(fs.existsSync(path.join(destModules, '@img/sharp-win32-x64/lib/libvips-42.dll'))).toBe(true);
        expect(fs.existsSync(path.join(destModules, '@img/sharp-win32-x64/lib/libvips-cpp-8.18.8.dll'))).toBe(true);
        expect(fs.existsSync(path.join(destModules, '@img/sharp-win32-x64/lib/glib-2.0/schemas/gschemas.compiled'))).toBe(true);
    });

    it('解包目录缺少桌面壳本地模块时抛错', () => {
        const release = makeTempDir();
        populateDir(path.join(release, 'resources', 'server'), SERVER_REQUIRED);
        populateDir(
            path.join(release, 'resources', 'app'),
            APP_REQUIRED.filter((file) => file !== 'url-policy.js'),
        );
        expect(() => verifyDesktopOutput(release, 'linux')).toThrow('url-policy.js');
    });

    it('main.js 引用的全部本地模块都存在且列入 build.fileOptions.files', () => {
        const localDeps = collectLocalRequires('main.js');
        expect(localDeps.length).toBeGreaterThan(0);
        for (const dep of localDeps) {
            expect(fs.existsSync(path.join(DESKTOP_DIR, dep))).toBe(true);
            expect(desktopPkg.build.fileOptions.files).toContain(dep);
        }
    });

    it('遵循 electron-builder v27 配置结构，不保留已移除的 v26 字段', () => {
        expect(desktopPkg.build.files).toBeUndefined();
        expect(desktopPkg.build.extraResources).toBeUndefined();
        expect(desktopPkg.build.mac?.identity).toBeUndefined();
        expect(desktopPkg.build.mac?.hardenedRuntime).toBeUndefined();
        expect(desktopPkg.build.mac?.sign).toEqual({ identity: '-', hardenedRuntime: false });
        // 避免 electron-builder v27 默认 nsis@2.0.4 的 makensis.cmd 在 Windows 下破坏引号与中文参数
        expect(desktopPkg.build.toolsets?.nsis).toBe('0.0.0');
        expect(desktopPkg.build.fileOptions.extraResources.map((entry) => entry.from)).toEqual([
            'server',
            'server/node_modules',
        ]);
    });
});

/** 递归收集文案对象中的全部字符串，动态文案以样例参数展开 */
function collectTexts(value: unknown): string[] {
    if (typeof value === 'function') return collectTexts(value('sample', 1, 'http://example.com'));
    if (typeof value === 'string') return [value];
    if (value && typeof value === 'object') {
        return Object.values(value as Record<string, unknown>).flatMap(collectTexts);
    }
    return [];
}

const CJK = /[\u4e00-\u9fff]/;

describe('desktop locale text', () => {
    it('中文与英文区域分别解析为 zh、en', () => {
        expect(localeText.resolveLocale('zh-CN')).toBe('zh');
        expect(localeText.resolveLocale('en-US')).toBe('en');
        expect(localeText.resolveLocale('en')).toBe('en');
        expect(localeText.resolveLocale('fr-FR')).toBe('zh');
    });

    it('zh-CN 使用中文文案，覆盖标题、加载页、弹窗与按钮', () => {
        const zh = localeText.desktopText('zh-CN');
        expect(zh.windowTitle).toBe('小马错题本');
        expect(zh.loadingTitle).toBe('小马错题本');
        expect(zh.loadingHint).toContain('正在启动');
        expect(zh.serviceStoppedTitle).toContain('服务已停止');
        expect(zh.startupFailedTitle).toContain('启动失败');
        expect(zh.crashTitle).toContain('异常退出');
        expect(zh.loadFailedTitle).toContain('加载失败');
        expect(zh.reloadButton).toBe('重新加载');
        expect(zh.quitButton).toBe('退出');
        const zhMenu = zh.menu as { openDataDir: string; openLogDir: string };
        const zhDownload = zh.download as { savedDetail: (savePath: string) => string };
        expect(zhMenu.openDataDir).toBe('打开数据目录');
        expect(zhMenu.openLogDir).toBe('打开日志目录');
        expect(zhDownload.savedDetail('/tmp/backup.json')).toContain('/tmp/backup.json');
    });

    it('en-US 全部文案为英文，不混入中文', () => {
        const en = localeText.desktopText('en-US');
        expect(en.windowTitle).toBe('Wrong Notebook');
        expect(en.reloadButton).toBe('Reload');
        expect(en.quitButton).toBe('Quit');
        for (const text of collectTexts(en)) {
            expect(text).not.toMatch(CJK);
        }
    });

    it('服务进程因信号终止（退出码为 null）时展示信号名称而非 null', () => {
        const zh = localeText.desktopText('zh-CN');
        const en = localeText.desktopText('en-US');
        const zhDetail = zh.serviceStoppedDetail as (code: number | null, log: string, signal?: string | null) => string;
        const enDetail = en.serviceStoppedDetail as (code: number | null, log: string, signal?: string | null) => string;
        expect(zhDetail(null, '/tmp/server.log', 'SIGSEGV')).toContain('信号 SIGSEGV');
        expect(enDetail(null, '/tmp/server.log', 'SIGSEGV')).toContain('signal SIGSEGV');
        expect(zhDetail(1, '/tmp/server.log', null)).toContain('退出码 1');
        expect(enDetail(1, '/tmp/server.log', null)).toContain('exit code 1');
    });
});
