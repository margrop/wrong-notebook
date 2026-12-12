import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAppConfig, invalidateAppConfigCache, updateAppConfig, updateAppConfigLocked } from '@/lib/config/store';

describe('config store cache and write lock (#252)', () => {
    let tempDir: string;
    const originalConfigDir = process.env.CONFIG_DIR;

    beforeEach(() => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ponynote-config-cache-'));
        process.env.CONFIG_DIR = tempDir;
        invalidateAppConfigCache();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        if (originalConfigDir === undefined) delete process.env.CONFIG_DIR;
        else process.env.CONFIG_DIR = originalConfigDir;
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('高频调用 getAppConfig() 命中内存缓存，不重复同步读盘或 chmodSync', () => {
        const configPath = path.join(tempDir, 'app-config.json');
        fs.writeFileSync(configPath, JSON.stringify({ allowRegistration: true, timeZone: 'Asia/Tokyo' }));

        const readSpy = vi.spyOn(fs, 'readFileSync');
        const chmodSpy = vi.spyOn(fs, 'chmodSync');

        const first = getAppConfig();
        const second = getAppConfig();
        const third = getAppConfig();

        expect(first.allowRegistration).toBe(true);
        expect(second.timeZone).toBe('Asia/Tokyo');
        expect(third.timeZone).toBe('Asia/Tokyo');
        expect(readSpy).toHaveBeenCalledTimes(1);
        expect(chmodSpy).toHaveBeenCalledTimes(1);

        // 返回值应为克隆，外部修改不影响缓存
        first.allowRegistration = false;
        expect(getAppConfig().allowRegistration).toBe(true);
    });

    it('配置文件内容变化时缓存自动失效并重新加载', () => {
        const configPath = path.join(tempDir, 'app-config.json');
        fs.writeFileSync(configPath, JSON.stringify({ allowRegistration: false }));
        expect(getAppConfig().allowRegistration).toBe(false);

        const nextContent = JSON.stringify({ allowRegistration: true, aiDailyLimit: 42 });
        fs.writeFileSync(configPath, nextContent);
        const now = new Date(Date.now() + 2000);
        fs.utimesSync(configPath, now, now);

        const reloaded = getAppConfig();
        expect(reloaded.allowRegistration).toBe(true);
        expect(reloaded.aiDailyLimit).toBe(42);
    });

    it('并发调用 updateAppConfigLocked 更新不同配置项时不会互相覆盖', async () => {
        updateAppConfig({ allowRegistration: false, aiDailyLimit: 10 });

        await Promise.all([
            updateAppConfigLocked(async () => {
                await new Promise((resolve) => setTimeout(resolve, 25));
                return { allowRegistration: true };
            }),
            updateAppConfigLocked(async () => {
                await new Promise((resolve) => setTimeout(resolve, 5));
                return { aiDailyLimit: 99 };
            }),
        ]);

        const finalConfig = getAppConfig();
        expect(finalConfig.allowRegistration).toBe(true);
        expect(finalConfig.aiDailyLimit).toBe(99);
    });
});
