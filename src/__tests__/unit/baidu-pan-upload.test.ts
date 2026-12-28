/**
 * 百度网盘正式版安装包自动上传脚本单元测试
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    computeBlockMd5List,
    normalizeBaiduDir,
    pruneOldBaiduFiles,
    refreshAccessToken,
    selectBaiduAssets,
    syncBaiduPanRelease,
    uploadBaiduFile,
} from '../../../scripts/package/baidu-pan-upload.mjs';

const tempDirs: string[] = [];

function createTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baidu-pan-test-'));
    tempDirs.push(dir);
    return dir;
}

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
});

describe('baidu-pan-upload', () => {
    it('校验目标目录必须位于 /apps/<app>/ 下并拒绝路径穿越', () => {
        expect(normalizeBaiduDir('/apps/小马错题本/最新正式版/')).toBe('/apps/小马错题本/最新正式版');
        expect(() => normalizeBaiduDir('/最新正式版')).toThrow();
        expect(() => normalizeBaiduDir('/apps/../etc')).toThrow();
    });

    it('默认同步目录中全部各平台安装包，并将 SHA256SUMS.txt 排在最后上传', () => {
        const dir = createTempDir();
        const allFiles = [
            'WrongNotebook-Win-Setup-2026.12.26-x64.exe',
            'WrongNotebook-Win-Portable-2026.12.26-x64.exe',
            'WrongNotebook-Mac-2026.12.26-arm64.dmg',
            'WrongNotebook-Mac-2026.12.26-arm64.zip',
            'WrongNotebook-Android-Phone-2026.12.26.apk',
            'WrongNotebook-Linux-2026.12.26-amd64.deb',
            'WrongNotebook-Synology-2026.12.26-x86_64.spk',
            'wrong-notebook-2026.12.26.tgz',
            'SHA256SUMS.txt',
        ];
        for (const name of allFiles) {
            fs.writeFileSync(path.join(dir, name), 'x');
        }

        const selected = selectBaiduAssets(dir).map((p) => path.basename(p));
        expect(selected).toHaveLength(allFiles.length);
        expect(selected[selected.length - 1]).toBe('SHA256SUMS.txt');
        expect(selected).toContain('WrongNotebook-Linux-2026.12.26-amd64.deb');
        expect(selected).toContain('WrongNotebook-Synology-2026.12.26-x86_64.spk');
        expect(selected).toContain('wrong-notebook-2026.12.26.tgz');

        // 也支持按需传入自定义正则过滤
        const filtered = selectBaiduAssets(dir, [/\.exe$/]).map((p) => path.basename(p));
        expect(filtered).toEqual([
            'WrongNotebook-Win-Portable-2026.12.26-x64.exe',
            'WrongNotebook-Win-Setup-2026.12.26-x64.exe',
        ]);
    });

    it('按指定分片大小计算各分片 MD5 列表', () => {
        const dir = createTempDir();
        const filePath = path.join(dir, 'sample.bin');
        fs.writeFileSync(filePath, Buffer.alloc(10, 0x61));

        const { size, blocks } = computeBlockMd5List(filePath, 4);
        expect(size).toBe(10);
        expect(blocks).toHaveLength(3);
        expect(blocks[0]).toMatch(/^[0-9a-f]{32}$/);
    });

    it('使用 refresh_token 刷新 access_token', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
            jsonResponse({ access_token: 'acc-123', refresh_token: 'ref-456', expires_in: 2592000 }),
        );
        const token = await refreshAccessToken({
            appKey: 'ak',
            secretKey: 'sk',
            refreshToken: 'ref-old',
            fetchImpl: fetchMock,
        });
        expect(token).toEqual({ accessToken: 'acc-123', refreshToken: 'ref-456', expiresIn: 2592000 });
    });

    it('支持三步分片上传与秒传跳过分片', async () => {
        const dir = createTempDir();
        const filePath = path.join(dir, 'WrongNotebook-Win-Setup-2026.12.26-x64.exe');
        fs.writeFileSync(filePath, 'abcdefghij'); // 10 bytes -> chunkSize 4 => 3 parts

        const fetchMock = vi.fn<typeof fetch>()
            // precreate
            .mockResolvedValueOnce(jsonResponse({ errno: 0, return_type: 1, uploadid: 'up-1', block_list: [0, 1, 2] }))
            // 3 parts
            .mockResolvedValueOnce(jsonResponse({ md5: 'm0' }))
            .mockResolvedValueOnce(jsonResponse({ md5: 'm1' }))
            .mockResolvedValueOnce(jsonResponse({ md5: 'm2' }))
            // create
            .mockResolvedValueOnce(jsonResponse({ errno: 0, fs_id: 12345 }));

        const res = await uploadBaiduFile({
            accessToken: 'acc',
            remoteDir: '/apps/小马错题本/最新正式版',
            filePath,
            chunkSize: 4,
            fetchImpl: fetchMock,
            retryDelayMs: 0,
        });

        expect(res).toEqual({
            name: 'WrongNotebook-Win-Setup-2026.12.26-x64.exe',
            path: '/apps/小马错题本/最新正式版/WrongNotebook-Win-Setup-2026.12.26-x64.exe',
            size: 10,
            rapidUpload: false,
        });
        expect(fetchMock).toHaveBeenCalledTimes(5);

        // 秒传场景
        const rapidFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
            jsonResponse({ errno: 0, return_type: 2, info: { fs_id: 999 } }),
        );
        const rapid = await uploadBaiduFile({
            accessToken: 'acc',
            remoteDir: '/apps/小马错题本/最新正式版',
            filePath,
            chunkSize: 4,
            fetchImpl: rapidFetch,
        });
        expect(rapid.rapidUpload).toBe(true);
        expect(rapidFetch).toHaveBeenCalledTimes(1);
    });

    it('新版上传全部成功后清理目录中的旧版文件，保留当前新版与子目录', async () => {
        const fetchMock = vi.fn<typeof fetch>()
            .mockResolvedValueOnce(jsonResponse({
                errno: 0,
                list: [
                    { isdir: 0, server_filename: 'WrongNotebook-Win-Setup-2026.12.20-x64.exe', path: '/apps/app/latest/WrongNotebook-Win-Setup-2026.12.20-x64.exe' },
                    { isdir: 0, server_filename: 'WrongNotebook-Win-Setup-2026.12.26-x64.exe', path: '/apps/app/latest/WrongNotebook-Win-Setup-2026.12.26-x64.exe' },
                    { isdir: 1, server_filename: 'archive', path: '/apps/app/latest/archive' },
                ],
            }))
            .mockResolvedValueOnce(jsonResponse({ errno: 0 }));

        const res = await pruneOldBaiduFiles({
            accessToken: 'acc',
            remoteDir: '/apps/app/latest',
            keepFileNames: ['WrongNotebook-Win-Setup-2026.12.26-x64.exe'],
            fetchImpl: fetchMock,
        });

        expect(res.deleted).toEqual(['/apps/app/latest/WrongNotebook-Win-Setup-2026.12.20-x64.exe']);
    });

    it('完整 syncBaiduPanRelease 串联刷新、上传与清理旧版', async () => {
        const dir = createTempDir();
        fs.writeFileSync(path.join(dir, 'WrongNotebook-Win-Setup-2026.12.26-x64.exe'), 'hello');

        const savedTokens: string[] = [];
        const fetchMock = vi.fn<typeof fetch>()
            // refresh token（模拟百度一次性轮转返回新 refresh_token）
            .mockResolvedValueOnce(jsonResponse({ access_token: 'acc-ok', refresh_token: 'ref-next', expires_in: 2592000 }))
            // precreate (rapid upload)
            .mockResolvedValueOnce(jsonResponse({ errno: 0, return_type: 2 }))
            // list for prune
            .mockResolvedValueOnce(jsonResponse({
                errno: 0,
                list: [
                    { isdir: 0, server_filename: 'WrongNotebook-Win-Setup-2026.12.20-x64.exe', path: '/apps/app/latest/WrongNotebook-Win-Setup-2026.12.20-x64.exe' },
                    { isdir: 0, server_filename: 'WrongNotebook-Win-Setup-2026.12.26-x64.exe', path: '/apps/app/latest/WrongNotebook-Win-Setup-2026.12.26-x64.exe' },
                ],
            }))
            // delete old
            .mockResolvedValueOnce(jsonResponse({ errno: 0 }));

        const res = await syncBaiduPanRelease({
            appKey: 'ak',
            secretKey: 'sk',
            refreshToken: 'ref',
            remoteDir: '/apps/app/latest',
            assetsDir: dir,
            fetchImpl: fetchMock,
            onRefreshToken: (next) => { savedTokens.push(next); },
            log: () => {},
        });

        expect(savedTokens).toEqual(['ref-next']);
        expect(res.uploaded).toHaveLength(1);
        expect(res.deleted).toEqual(['/apps/app/latest/WrongNotebook-Win-Setup-2026.12.20-x64.exe']);
    });
});
