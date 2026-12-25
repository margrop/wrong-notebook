/**
 * Winget 清单生成脚本测试：校验和解析与 4 个标准 YAML 清单渲染
 */
import { describe, expect, it } from 'vitest';
import {
    renderWingetManifests,
    resolveWinSetupChecksum,
    WINGET_PACKAGE_IDENTIFIER,
} from '../../../scripts/package/winget-manifest.mjs';

const SETUP_SHA = 'd078cb25ebf809031b177025e2a84bbffbe7bdecf47b8cd5643f33b109190fc4';

describe('winget-manifest generator', () => {
    it('解析 SHA256SUMS 并提取 Windows Setup x64 校验和', () => {
        const content = `${SETUP_SHA}  WrongNotebook-Win-Setup-2026.12.20-x64.exe\n`;
        expect(resolveWinSetupChecksum('v2026.12.20', content)).toEqual({
            version: '2026.12.20',
            x64Sha256: SETUP_SHA,
        });
    });

    it('缺少 Setup 安装包校验和时抛出错误', () => {
        expect(() => resolveWinSetupChecksum('2026.12.20', '')).toThrow('WrongNotebook-Win-Setup-2026.12.20-x64.exe');
    });

    it('渲染 version、installer 与中英文 locale 四个 YAML 文件', () => {
        const files = renderWingetManifests({ version: 'v2026.12.20', x64Sha256: SETUP_SHA });
        expect(Object.keys(files).sort()).toEqual([
            `${WINGET_PACKAGE_IDENTIFIER}.installer.yaml`,
            `${WINGET_PACKAGE_IDENTIFIER}.locale.en-US.yaml`,
            `${WINGET_PACKAGE_IDENTIFIER}.locale.zh-CN.yaml`,
            `${WINGET_PACKAGE_IDENTIFIER}.yaml`,
        ]);

        const installerYaml = files[`${WINGET_PACKAGE_IDENTIFIER}.installer.yaml`];
        expect(installerYaml).toContain('InstallerType: nullsoft');
        expect(installerYaml).toContain(`InstallerSha256: ${SETUP_SHA.toUpperCase()}`);
        expect(installerYaml).toContain('WrongNotebook-Win-Setup-2026.12.20-x64.exe');

        expect(files[`${WINGET_PACKAGE_IDENTIFIER}.locale.zh-CN.yaml`]).toContain('PackageName: 小马错题本');
    });

    it('拒绝非法版本号或非法 SHA256', () => {
        expect(() => renderWingetManifests({ version: 'bad version', x64Sha256: SETUP_SHA })).toThrow();
        expect(() => renderWingetManifests({ version: '2026.12.20', x64Sha256: 'short' })).toThrow();
    });
});
