/**
 * 桌面端打包与界面文案单元测试
 * 覆盖安装包解包目录校验、中文/英文文案切换，避免英文系统出现中文弹窗
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { afterEach, describe, expect, it } from 'vitest';
import { verifyDesktopOutput } from '../../../scripts/package/build.mjs';

const require = createRequire(import.meta.url);
const localeText = require('../../../packaging/desktop/locale-text.js') as {
    resolveLocale: (locale: string) => 'zh' | 'en';
    desktopText: (locale: string) => Record<string, unknown>;
};

const REQUIRED = [
    'launcher.js',
    'server.js',
    '.next/BUILD_ID',
    'node_modules/.prisma/client/index.js',
    'prisma/seed.db',
    'dist-scripts/scripts/seed-chinese-primary.js',
    'dist-scripts/scripts/seed-university-grades.js',
];

const tempDirs: string[] = [];

function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-verify-'));
    tempDirs.push(dir);
    return dir;
}

afterEach(() => {
    for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('desktop package output', () => {
    it('缺少 electron-builder 解包目录时抛错而不是静默跳过', () => {
        const release = makeTempDir();
        expect(() => verifyDesktopOutput(release)).toThrow('未找到 electron-builder 解包目录');
    });

    it('解包目录内服务端必需文件齐全时通过', () => {
        const release = makeTempDir();
        const serverRoot = path.join(release, 'resources', 'server');
        fs.mkdirSync(serverRoot, { recursive: true });
        for (const file of REQUIRED) {
            const full = path.join(serverRoot, file);
            fs.mkdirSync(path.dirname(full), { recursive: true });
            fs.writeFileSync(full, '');
        }
        expect(() => verifyDesktopOutput(release)).not.toThrow();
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
});
