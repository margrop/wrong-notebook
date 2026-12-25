import fs from 'fs';
import path from 'path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getEffectiveConfigProvenance } from '@/lib/config/provenance';

describe('Runtime scripts manifest consistency (#385)', () => {
    const root = process.cwd();
    const manifestPath = path.join(root, 'scripts/runtime-scripts.manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
        compile: string[];
        seedAdmin: string;
        startupSeed: string[];
        upgradeScripts: string[];
    };

    it('所有清单脚本文件均真实存在于仓库中', () => {
        for (const rel of [...manifest.compile, manifest.seedAdmin]) {
            expect(fs.existsSync(path.join(root, rel)), `${rel} should exist`).toBe(true);
        }
    });

    it('Dockerfile、docker-entrypoint.sh、launcher.js 与 build.mjs 均与单一清单保持一致', () => {
        const dockerfile = fs.readFileSync(path.join(root, 'Dockerfile'), 'utf-8');
        const entrypoint = fs.readFileSync(path.join(root, 'docker-entrypoint.sh'), 'utf-8');
        const launcher = fs.readFileSync(path.join(root, 'packaging/runtime/launcher.js'), 'utf-8');
        const buildMjs = fs.readFileSync(path.join(root, 'scripts/package/build.mjs'), 'utf-8');

        for (const tsFile of manifest.compile) {
            expect(dockerfile).toContain(tsFile);
        }
        expect(dockerfile).toContain(manifest.seedAdmin);
        expect(dockerfile).toContain('scripts/runtime-scripts.manifest.json');

        for (const jsFile of manifest.startupSeed) {
            expect(entrypoint).toContain(jsFile);
        }
        expect(launcher).toContain('runtime-scripts.manifest.json');
        expect(buildMjs).toContain('runtime-scripts.manifest.json');
    });
});

describe('getEffectiveConfigProvenance (#385)', () => {
    const origEnv = { ...process.env };

    beforeEach(() => {
        vi.resetModules();
    });

    afterEach(() => {
        process.env = { ...origEnv };
    });

    it('正确标注 env / default 来源并对 URL 脱敏，不泄露密钥或路径', () => {
        process.env.DATABASE_URL = 'file:/secret/internal/path/prod.db';
        process.env.NEXTAUTH_URL = 'https://user:pass@notes.example.com/app?token=abc';
        process.env.MEDIA_STORAGE = 'local';

        const entries = getEffectiveConfigProvenance();
        const byKey = Object.fromEntries(entries.map((e) => [e.key, e]));

        expect(byKey.DATABASE_URL).toEqual({
            key: 'DATABASE_URL',
            value: 'file:.../prod.db',
            source: 'env',
        });
        expect(byKey.NEXTAUTH_URL).toEqual({
            key: 'NEXTAUTH_URL',
            value: 'https://notes.example.com',
            source: 'env',
        });
        expect(byKey.MEDIA_STORAGE).toEqual({
            key: 'MEDIA_STORAGE',
            value: 'local',
            source: 'env',
        });
    });
});
