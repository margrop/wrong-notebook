/**
 * CNB（cnb.cool）Release 同步脚本单元测试：参数校验、创建/复用 Release、三步上传与重试
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    ensureCnbRelease,
    normalizeRepoSlug,
    normalizeTagName,
    resolveVerifyUrl,
    syncCnbRelease,
    uploadCnbAsset,
} from '../../../scripts/package/cnb-release.mjs';

const tempDirs: string[] = [];

function createTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cnb-release-test-'));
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

describe('cnb-release sync helpers', () => {
    it('规范化 CNB 仓库 slug 并拒绝非法路径', () => {
        expect(normalizeRepoSlug('margrop/wrong-notebook')).toBe('margrop/wrong-notebook');
        expect(normalizeRepoSlug('https://cnb.cool/org/sub/wrong-notebook.git')).toBe('org/sub/wrong-notebook');
        expect(() => normalizeRepoSlug('only-one-segment')).toThrow();
        expect(() => normalizeRepoSlug('margrop/../evil')).toThrow();
    });

    it('校验 Release 标签名格式', () => {
        expect(normalizeTagName('v2026.12.26')).toBe('v2026.12.26');
        expect(() => normalizeTagName('2026.12.26')).toThrow();
        expect(() => normalizeTagName('v2026.12.26/bad')).toThrow();
    });

    it('补全 verify_url 并默认附加 ttl=0', () => {
        expect(resolveVerifyUrl('https://api.cnb.cool', '/margrop/wrong-notebook/-/releases/1/asset-upload-confirmation/tok/a.exe'))
            .toBe('https://api.cnb.cool/margrop/wrong-notebook/-/releases/1/asset-upload-confirmation/tok/a.exe?ttl=0');
        expect(resolveVerifyUrl('https://api.cnb.cool', 'https://api.cnb.cool/confirm?ttl=7'))
            .toBe('https://api.cnb.cool/confirm?ttl=7');
    });

    it('同名 Release 已存在时直接复用，不存在时创建正式版 Release', async () => {
        const existingFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
            jsonResponse({ id: 'rel-existing', tag_name: 'v2026.12.26' }, 200),
        );
        const reused = await ensureCnbRelease({
            repo: 'margrop/wrong-notebook',
            token: 'cnb-tok',
            tag: 'v2026.12.26',
            fetchImpl: existingFetch,
        });
        expect(reused).toEqual({ release: { id: 'rel-existing', tag_name: 'v2026.12.26' }, created: false });
        expect(existingFetch).toHaveBeenCalledTimes(1);

        const createFetch = vi.fn<typeof fetch>()
            .mockResolvedValueOnce(jsonResponse({ message: 'not found' }, 404))
            .mockResolvedValueOnce(jsonResponse({ id: 'rel-new', tag_name: 'v2026.12.26' }, 201));
        const created = await ensureCnbRelease({
            repo: 'margrop/wrong-notebook',
            token: 'cnb-tok',
            tag: 'v2026.12.26',
            body: '更新说明',
            fetchImpl: createFetch,
        });
        expect(created).toEqual({ release: { id: 'rel-new', tag_name: 'v2026.12.26' }, created: true });
        const [, createInit] = createFetch.mock.calls[1];
        expect(JSON.parse(String(createInit?.body))).toMatchObject({
            tag_name: 'v2026.12.26',
            make_latest: 'true',
            prerelease: false,
            body: '更新说明',
        });
    });

    it('上传附件时遵循预签名无鉴权 PUT 与 Bearer Token 确认，并支持瞬时失败重试', async () => {
        const dir = createTempDir();
        const filePath = path.join(dir, 'WrongNotebook-Win-Setup-2026.12.26-x64.exe');
        fs.writeFileSync(filePath, 'fake-installer-binary');

        const fetchMock = vi.fn<typeof fetch>()
            // 第 1 次尝试：PUT 模拟 502
            .mockResolvedValueOnce(jsonResponse({
                upload_url: 'https://cos.example.com/presigned-1',
                verify_url: '/margrop/wrong-notebook/-/releases/99/asset-upload-confirmation/t1/file',
            }))
            .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
            // 第 2 次尝试：全链路成功
            .mockResolvedValueOnce(jsonResponse({
                upload_url: 'https://cos.example.com/presigned-2',
                verify_url: '/margrop/wrong-notebook/-/releases/99/asset-upload-confirmation/t2/file',
            }))
            .mockResolvedValueOnce(new Response('', { status: 200 }))
            .mockResolvedValueOnce(jsonResponse({ ok: true }, 200));

        const res = await uploadCnbAsset({
            repo: 'margrop/wrong-notebook',
            token: 'secret-token',
            releaseId: '99',
            filePath,
            fetchImpl: fetchMock,
            retries: 2,
            retryDelayMs: 0,
        });

        expect(res).toEqual({
            name: 'WrongNotebook-Win-Setup-2026.12.26-x64.exe',
            size: Buffer.byteLength('fake-installer-binary'),
        });
        // 核实 PUT 请求不包含 Authorization 头
        const putCall = fetchMock.mock.calls[3];
        expect(putCall[0]).toBe('https://cos.example.com/presigned-2');
        expect(putCall[1]?.method).toBe('PUT');
        expect((putCall[1]?.headers as Record<string, string>)?.Authorization).toBeUndefined();
        // 核实 verify 请求带 Bearer Token 且附加 ttl=0
        const verifyCall = fetchMock.mock.calls[4];
        expect(verifyCall[0]).toBe('https://api.cnb.cool/margrop/wrong-notebook/-/releases/99/asset-upload-confirmation/t2/file?ttl=0');
        expect((verifyCall[1]?.headers as Record<string, string>)?.Authorization).toBe('Bearer secret-token');
    });

    it('按文件名顺序批量同步目录中的全部 Release 附件', async () => {
        const dir = createTempDir();
        fs.writeFileSync(path.join(dir, 'SHA256SUMS.txt'), 'abc  demo.exe\n');
        fs.writeFileSync(path.join(dir, 'demo.exe'), '12345');

        const fetchMock = vi.fn<typeof fetch>()
            // ensureCnbRelease -> GET 200
            .mockResolvedValueOnce(jsonResponse({ id: 'rel-1', tag_name: 'v2026.12.26' }, 200))
            // file 1: SHA256SUMS.txt
            .mockResolvedValueOnce(jsonResponse({ upload_url: 'https://cos.example.com/1', verify_url: 'https://api.cnb.cool/v1' }))
            .mockResolvedValueOnce(new Response('', { status: 200 }))
            .mockResolvedValueOnce(jsonResponse({ ok: true }, 200))
            // file 2: demo.exe
            .mockResolvedValueOnce(jsonResponse({ upload_url: 'https://cos.example.com/2', verify_url: 'https://api.cnb.cool/v2' }))
            .mockResolvedValueOnce(new Response('', { status: 200 }))
            .mockResolvedValueOnce(jsonResponse({ ok: true }, 200));

        const result = await syncCnbRelease({
            repo: 'margrop/wrong-notebook',
            token: 'secret-token',
            tag: 'v2026.12.26',
            assetsDir: dir,
            fetchImpl: fetchMock,
            retryDelayMs: 0,
            log: () => {},
        });

        expect(result.releaseId).toBe('rel-1');
        expect(result.count).toBe(2);
        expect(result.uploaded.map((u) => u.name)).toEqual(['demo.exe', 'SHA256SUMS.txt']);
    });
});
