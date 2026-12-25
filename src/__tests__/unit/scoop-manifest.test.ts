/**
 * Scoop 清单生成脚本测试：校验和解析、缺失报错与 JSON 清单渲染
 */
import { describe, expect, it } from 'vitest';
import {
    renderScoopManifest,
    resolveWinPortableChecksum,
} from '../../../scripts/package/scoop-manifest.mjs';

const PORTABLE_SHA = 'd258a32edf3b22b21f4fb1fcad737cde2d396a974f5b261e5e148686a3973d44';

describe('scoop-manifest generator', () => {
    it('解析 SHA256SUMS 并提取 Windows Portable x64 校验和', () => {
        const content = [
            `${PORTABLE_SHA.toUpperCase()}  WrongNotebook-Win-Portable-2026.12.20-x64.exe`,
            'd078cb25ebf809031b177025e2a84bbffbe7bdecf47b8cd5643f33b109190fc4  WrongNotebook-Win-Setup-2026.12.20-x64.exe',
        ].join('\n');

        expect(resolveWinPortableChecksum('v2026.12.20', content)).toEqual({
            version: '2026.12.20',
            x64Sha256: PORTABLE_SHA,
        });
    });

    it('缺少 Portable 安装包校验和时抛出错误', () => {
        expect(() => resolveWinPortableChecksum('2026.12.20', '')).toThrow('WrongNotebook-Win-Portable-2026.12.20-x64.exe');
    });

    it('渲染标准 Scoop 清单 JSON，包含下载地址、快捷方式与 autoupdate 配置', () => {
        const raw = renderScoopManifest({ version: 'v2026.12.20', x64Sha256: PORTABLE_SHA });
        const parsed = JSON.parse(raw);

        expect(parsed.version).toBe('2026.12.20');
        expect(parsed.license).toBe('MIT');
        expect(parsed.architecture['64bit']).toEqual({
            url: 'https://github.com/margrop/wrong-notebook/releases/download/v2026.12.20/WrongNotebook-Win-Portable-2026.12.20-x64.exe#/WrongNotebook.exe',
            hash: PORTABLE_SHA,
        });
        expect(parsed.shortcuts).toEqual([['WrongNotebook.exe', 'WrongNotebook']]);
        expect(parsed.autoupdate.architecture['64bit'].hash.url).toBe('$baseurl/SHA256SUMS.txt');
    });

    it('拒绝非法版本号或非法 SHA256', () => {
        expect(() => renderScoopManifest({ version: '2026.12.20"bad', x64Sha256: PORTABLE_SHA })).toThrow();
        expect(() => renderScoopManifest({ version: '2026.12.20', x64Sha256: 'invalid' })).toThrow();
    });
});
