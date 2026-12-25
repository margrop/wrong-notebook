/**
 * Homebrew Cask 生成脚本测试：校验和解析、缺失校验和报错与 Cask 模板渲染
 */
import { describe, expect, it } from 'vitest';
import {
    parseSha256Sums,
    renderHomebrewCask,
    resolveMacDmgChecksums,
} from '../../../scripts/package/homebrew-cask.mjs';

const ARM_SHA = '3063859b83f89ddf56dd96e112cebf33945646fc8d1975441877ced3dcd3783b';
const X64_SHA = 'c26f3272d622d65ea49d47d927a45f8f0c6d293c6dac449fbe253d6bd545b2cd';

describe('homebrew-cask generator', () => {
    it('解析 SHA256SUMS 并提取 arm64 与 x64 macOS DMG 校验和', () => {
        const content = [
            `${ARM_SHA.toUpperCase()}  WrongNotebook-Mac-2026.12.20-arm64.dmg`,
            `${X64_SHA} *dist/WrongNotebook-Mac-2026.12.20-x64.dmg`,
            'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  WrongNotebook-Win-Setup-2026.12.20-x64.exe',
        ].join('\n');

        const map = parseSha256Sums(content);
        expect(map.get('WrongNotebook-Mac-2026.12.20-arm64.dmg')).toBe(ARM_SHA);
        expect(map.get('WrongNotebook-Mac-2026.12.20-x64.dmg')).toBe(X64_SHA);

        expect(resolveMacDmgChecksums('v2026.12.20', content)).toEqual({
            version: '2026.12.20',
            arm64Sha256: ARM_SHA,
            x64Sha256: X64_SHA,
        });
    });

    it('缺少任一架构 DMG 校验和时抛出错误', () => {
        const onlyArm = `${ARM_SHA}  WrongNotebook-Mac-2026.12.20-arm64.dmg\n`;
        expect(() => resolveMacDmgChecksums('2026.12.20', onlyArm)).toThrow('WrongNotebook-Mac-2026.12.20-x64.dmg');
    });

    it('渲染标准 Homebrew Cask 文件并包含架构、版本号、校验和与清理路径', () => {
        const rb = renderHomebrewCask({
            version: 'v2026.12.20',
            arm64Sha256: ARM_SHA,
            x64Sha256: X64_SHA,
        });

        expect(rb).toContain('cask "wrong-notebook" do');
        expect(rb).toContain('arch arm: "arm64", intel: "x64"');
        expect(rb).toContain('version "2026.12.20"');
        expect(rb).toContain(`sha256 arm:   "${ARM_SHA}",`);
        expect(rb).toContain(`intel: "${X64_SHA}"`);
        expect(rb).toContain('app "WrongNotebook.app"');
        expect(rb).toContain('io.github.margrop.wrongnotebook.plist');
        expect(rb).toContain('--no-quarantine margrop/tap/wrong-notebook');
    });

    it('拒绝非法版本号或非法 SHA256', () => {
        expect(() => renderHomebrewCask({ version: '2026.12.20"bad', arm64Sha256: ARM_SHA, x64Sha256: X64_SHA })).toThrow();
        expect(() => renderHomebrewCask({ version: '2026.12.20', arm64Sha256: 'not-a-hash', x64Sha256: X64_SHA })).toThrow();
    });
});
