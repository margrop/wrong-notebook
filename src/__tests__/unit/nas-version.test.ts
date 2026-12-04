/**
 * NAS 套件版本号：群晖 build 号必须严格大于同日预览版，威联通 QPKG_VER 不得截断撞车。
 */
import { describe, expect, it } from 'vitest';
import { qnapVersion, synologyVersion } from '../../../scripts/package/nas-version.mjs';

describe('synologyVersion', () => {
    it('预览版保留序号，正式版补 9999', () => {
        expect(synologyVersion('v2026.10.22-1')).toBe('2026.10.22-1');
        expect(synologyVersion('v2026.10.22-10')).toBe('2026.10.22-10');
        expect(synologyVersion('v2026.10.22')).toBe('2026.10.22-9999');
    });

    it('同日版本严格递增：预览 -1 < -2 < -10 < 正式版', () => {
        const ranks = ['v2026.10.22-1', 'v2026.10.22-2', 'v2026.10.22-10', 'v2026.10.22']
            .map((value) => Number(synologyVersion(value).split("-").pop()));
        expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
        expect(new Set(ranks).size).toBe(ranks.length);
    });

    it('无法识别的版本号抛错', () => {
        expect(() => synologyVersion('2026.10')).toThrow('无法识别的版本号');
    });
});

describe('qnapVersion', () => {
    it('总长不超过 10 个字符且同日版本严格递增', () => {
        const values = ['v2026.10.22-1', 'v2026.10.22-2', 'v2026.10.22-10', 'v2026.10.22'];
        const versions = values.map(qnapVersion);
        expect(versions).toEqual(['261022.001', '261022.002', '261022.010', '261022.999']);
        for (const version of versions) expect(version.length).toBeLessThanOrEqual(10);
        const ranks = versions.map((version) => Number(version.split(".").pop()));
        expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
        expect(new Set(ranks).size).toBe(ranks.length);
    });

    it('预览版序号超出三位范围时抛错', () => {
        expect(() => qnapVersion('2026.10.22-999')).toThrow('预览版序号超出');
    });
});
