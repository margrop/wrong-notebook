#!/usr/bin/env node
/**
 * 根据版本号和 SHA256SUMS.txt 生成 microsoft/winget-pkgs 所需的 multi-file YAML 清单。
 * 用法：node scripts/package/winget-manifest.mjs --version 2026.12.20 --checksums assets/SHA256SUMS.txt --output-dir manifests/m/margrop/WrongNotebook/2026.12.20
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseSha256Sums } from './homebrew-cask.mjs';

const SHA256_RE = /^[0-9a-f]{64}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;
const MANIFEST_VERSION = '1.10.0';
export const WINGET_PACKAGE_IDENTIFIER = 'margrop.WrongNotebook';

export function winSetupFileName(version) {
    return `WrongNotebook-Win-Setup-${version}-x64.exe`;
}

/** 从 SHA256SUMS 文本中提取 Windows NSIS 安装版的校验和 */
export function resolveWinSetupChecksum(version, checksumsContent) {
    const cleanVersion = String(version || '').replace(/^v/, '').trim();
    if (!VERSION_RE.test(cleanVersion)) {
        throw new Error(`Invalid version: ${version}`);
    }
    const sums = parseSha256Sums(checksumsContent);
    const fileName = winSetupFileName(cleanVersion);
    const x64Sha256 = sums.get(fileName);
    if (!x64Sha256) throw new Error(`Missing checksum for ${fileName}`);
    return { version: cleanVersion, x64Sha256 };
}

/** 渲染 Winget 4 个标准 YAML 清单文件 */
export function renderWingetManifests({ version, x64Sha256 }) {
    const cleanVersion = String(version || '').replace(/^v/, '').trim();
    if (!VERSION_RE.test(cleanVersion)) {
        throw new Error(`Invalid version: ${version}`);
    }
    const hashLower = String(x64Sha256 || '').toLowerCase();
    if (!SHA256_RE.test(hashLower)) throw new Error(`Invalid x64 sha256: ${x64Sha256}`);
    const hashUpper = hashLower.toUpperCase();

    const id = WINGET_PACKAGE_IDENTIFIER;
    const installerUrl = `https://github.com/margrop/wrong-notebook/releases/download/v${cleanVersion}/${winSetupFileName(cleanVersion)}`;

    return {
        [`${id}.yaml`]: [
            `# yaml-language-server: $schema=https://aka.ms/winget-manifest.version.${MANIFEST_VERSION}.schema.json`,
            '',
            `PackageIdentifier: ${id}`,
            `PackageVersion: ${cleanVersion}`,
            'DefaultLocale: en-US',
            'ManifestType: version',
            `ManifestVersion: ${MANIFEST_VERSION}`,
            '',
        ].join('\n'),
        [`${id}.installer.yaml`]: [
            `# yaml-language-server: $schema=https://aka.ms/winget-manifest.installer.${MANIFEST_VERSION}.schema.json`,
            '',
            `PackageIdentifier: ${id}`,
            `PackageVersion: ${cleanVersion}`,
            'InstallerType: nullsoft',
            'UpgradeBehavior: install',
            'Installers:',
            '- Architecture: x64',
            `  InstallerUrl: ${installerUrl}`,
            `  InstallerSha256: ${hashUpper}`,
            'ManifestType: installer',
            `ManifestVersion: ${MANIFEST_VERSION}`,
            '',
        ].join('\n'),
        [`${id}.locale.en-US.yaml`]: [
            `# yaml-language-server: $schema=https://aka.ms/winget-manifest.defaultLocale.${MANIFEST_VERSION}.schema.json`,
            '',
            `PackageIdentifier: ${id}`,
            `PackageVersion: ${cleanVersion}`,
            'PackageLocale: en-US',
            'Publisher: margrop',
            'PublisherUrl: https://www.ponynote.com/',
            'PublisherSupportUrl: https://github.com/margrop/wrong-notebook/issues',
            'PrivacyUrl: https://www.ponynote.com/en/privacy/',
            'PackageName: WrongNotebook',
            'PackageUrl: https://github.com/margrop/wrong-notebook',
            'License: MIT',
            'LicenseUrl: https://github.com/margrop/wrong-notebook/blob/main/LICENSE',
            'ShortDescription: AI-powered wrong notebook for managing and practicing mistakes',
            `ReleaseNotesUrl: https://github.com/margrop/wrong-notebook/releases/tag/v${cleanVersion}`,
            'ManifestType: defaultLocale',
            `ManifestVersion: ${MANIFEST_VERSION}`,
            '',
        ].join('\n'),
        [`${id}.locale.zh-CN.yaml`]: [
            `# yaml-language-server: $schema=https://aka.ms/winget-manifest.locale.${MANIFEST_VERSION}.schema.json`,
            '',
            `PackageIdentifier: ${id}`,
            `PackageVersion: ${cleanVersion}`,
            'PackageLocale: zh-CN',
            'Publisher: margrop',
            'PublisherUrl: https://www.ponynote.com/',
            'PublisherSupportUrl: https://github.com/margrop/wrong-notebook/issues',
            'PrivacyUrl: https://www.ponynote.com/privacy/',
            'PackageName: 小马错题本',
            'PackageUrl: https://github.com/margrop/wrong-notebook',
            'License: MIT',
            'LicenseUrl: https://github.com/margrop/wrong-notebook/blob/main/LICENSE',
            'ShortDescription: AI 错题本应用，支持题目识别、解析、知识点标签管理与复习练习',
            `ReleaseNotesUrl: https://github.com/margrop/wrong-notebook/releases/tag/v${cleanVersion}`,
            'ManifestType: locale',
            `ManifestVersion: ${MANIFEST_VERSION}`,
            '',
        ].join('\n'),
    };
}

function parseArgs(argv) {
    const options = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--version' || arg === '--checksums' || arg === '--output-dir') {
            options[arg.slice(2)] = argv[++i];
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const { version, checksums, 'output-dir': outputDir } = parseArgs(process.argv.slice(2));
    if (!version || !checksums || !outputDir) {
        console.error('Usage: node scripts/package/winget-manifest.mjs --version <ver> --checksums <SHA256SUMS.txt> --output-dir <dir>');
        process.exit(1);
    }
    const content = fs.readFileSync(checksums, 'utf8');
    const resolved = resolveWinSetupChecksum(version, content);
    const files = renderWingetManifests(resolved);
    const resolvedDir = path.resolve(outputDir);
    fs.mkdirSync(resolvedDir, { recursive: true });
    for (const [name, body] of Object.entries(files)) {
        fs.writeFileSync(path.join(resolvedDir, name), body, 'utf8');
    }
}
