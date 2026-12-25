#!/usr/bin/env node
/**
 * 根据版本号和 SHA256SUMS.txt 生成 Homebrew Cask 定义（Casks/wrong-notebook.rb）。
 * 用法：node scripts/package/homebrew-cask.mjs --version 2026.12.20 --checksums assets/SHA256SUMS.txt [--output Casks/wrong-notebook.rb]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SHA256_RE = /^[0-9a-f]{64}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;

/** 解析 sha256sum 输出文本，返回 文件名 -> 小写 SHA256 的映射 */
export function parseSha256Sums(content) {
    const map = new Map();
    for (const rawLine of String(content).split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line) continue;
        const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
        if (!match) continue;
        const [, hash, filePath] = match;
        const baseName = path.basename(filePath.trim());
        map.set(baseName, hash.toLowerCase());
    }
    return map;
}

export function macDmgFileName(version, arch) {
    return `WrongNotebook-Mac-${version}-${arch}.dmg`;
}

/** 从 SHA256SUMS 文本中提取 macOS arm64 / x64 DMG 的校验和 */
export function resolveMacDmgChecksums(version, checksumsContent) {
    const cleanVersion = String(version || '').replace(/^v/, '').trim();
    if (!VERSION_RE.test(cleanVersion)) {
        throw new Error(`Invalid version: ${version}`);
    }
    const sums = parseSha256Sums(checksumsContent);
    const arm64File = macDmgFileName(cleanVersion, 'arm64');
    const x64File = macDmgFileName(cleanVersion, 'x64');
    const arm64Sha256 = sums.get(arm64File);
    const x64Sha256 = sums.get(x64File);
    if (!arm64Sha256) throw new Error(`Missing checksum for ${arm64File}`);
    if (!x64Sha256) throw new Error(`Missing checksum for ${x64File}`);
    return { version: cleanVersion, arm64Sha256, x64Sha256 };
}

/** 渲染 Homebrew Cask 文件内容 */
export function renderHomebrewCask({ version, arm64Sha256, x64Sha256 }) {
    const cleanVersion = String(version || '').replace(/^v/, '').trim();
    if (!VERSION_RE.test(cleanVersion)) {
        throw new Error(`Invalid version: ${version}`);
    }
    const arm = String(arm64Sha256 || '').toLowerCase();
    const intel = String(x64Sha256 || '').toLowerCase();
    if (!SHA256_RE.test(arm)) throw new Error(`Invalid arm64 sha256: ${arm64Sha256}`);
    if (!SHA256_RE.test(intel)) throw new Error(`Invalid x64 sha256: ${x64Sha256}`);

    return [
        'cask "wrong-notebook" do',
        '  arch arm: "arm64", intel: "x64"',
        '',
        `  version "${cleanVersion}"`,
        `  sha256 arm:   "${arm}",`,
        `         intel: "${intel}"`,
        '',
        '  url "https://github.com/margrop/wrong-notebook/releases/download/v#{version}/WrongNotebook-Mac-#{version}-#{arch}.dmg",',
        '      verified: "github.com/margrop/wrong-notebook/"',
        '  name "WrongNotebook"',
        '  desc "AI-powered wrong notebook for managing and practicing mistakes"',
        '  homepage "https://www.ponynote.com/"',
        '',
        '  livecheck do',
        '    url :url',
        '    strategy :github_latest',
        '  end',
        '',
        '  app "WrongNotebook.app"',
        '',
        '  zap trash: [',
        '    "~/Library/Application Support/WrongNotebook",',
        '    "~/Library/Preferences/io.github.margrop.wrongnotebook.plist",',
        '    "~/Library/Saved Application State/io.github.margrop.wrongnotebook.savedState",',
        '  ]',
        '',
        '  caveats <<~EOS',
        '    WrongNotebook is currently ad-hoc signed without Apple notarization.',
        '    If macOS blocks opening the app on first launch, install with:',
        '      brew install --cask --no-quarantine margrop/tap/wrong-notebook',
        '    Or remove the quarantine attribute after installation:',
        '      xattr -cr /Applications/WrongNotebook.app',
        '  EOS',
        'end',
        '',
    ].join('\n');
}

function parseArgs(argv) {
    const options = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--version' || arg === '--checksums' || arg === '--output') {
            options[arg.slice(2)] = argv[++i];
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const { version, checksums, output } = parseArgs(process.argv.slice(2));
    if (!version || !checksums) {
        console.error('Usage: node scripts/package/homebrew-cask.mjs --version <ver> --checksums <SHA256SUMS.txt> [--output <path>]');
        process.exit(1);
    }
    const content = fs.readFileSync(checksums, 'utf8');
    const resolved = resolveMacDmgChecksums(version, content);
    const cask = renderHomebrewCask(resolved);
    if (output) {
        fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
        fs.writeFileSync(output, cask, 'utf8');
    } else {
        process.stdout.write(cask);
    }
}
