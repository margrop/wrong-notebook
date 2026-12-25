#!/usr/bin/env node
/**
 * 根据版本号和 SHA256SUMS.txt 生成 Scoop 清单（bucket/wrong-notebook.json）。
 * 用法：node scripts/package/scoop-manifest.mjs --version 2026.12.20 --checksums assets/SHA256SUMS.txt [--output bucket/wrong-notebook.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseSha256Sums } from './homebrew-cask.mjs';

const SHA256_RE = /^[0-9a-f]{64}$/;
const VERSION_RE = /^[0-9A-Za-z][0-9A-Za-z.+-]*$/;

export function winPortableFileName(version) {
    return `WrongNotebook-Win-Portable-${version}-x64.exe`;
}

/** 从 SHA256SUMS 文本中提取 Windows Portable x64 的校验和 */
export function resolveWinPortableChecksum(version, checksumsContent) {
    const cleanVersion = String(version || '').replace(/^v/, '').trim();
    if (!VERSION_RE.test(cleanVersion)) {
        throw new Error(`Invalid version: ${version}`);
    }
    const sums = parseSha256Sums(checksumsContent);
    const fileName = winPortableFileName(cleanVersion);
    const x64Sha256 = sums.get(fileName);
    if (!x64Sha256) throw new Error(`Missing checksum for ${fileName}`);
    return { version: cleanVersion, x64Sha256 };
}

/** 渲染 Scoop 清单 JSON 文本 */
export function renderScoopManifest({ version, x64Sha256 }) {
    const cleanVersion = String(version || '').replace(/^v/, '').trim();
    if (!VERSION_RE.test(cleanVersion)) {
        throw new Error(`Invalid version: ${version}`);
    }
    const hash = String(x64Sha256 || '').toLowerCase();
    if (!SHA256_RE.test(hash)) throw new Error(`Invalid x64 sha256: ${x64Sha256}`);

    const manifest = {
        version: cleanVersion,
        description: 'AI-powered wrong notebook for managing and practicing mistakes',
        homepage: 'https://www.ponynote.com/',
        license: 'MIT',
        architecture: {
            '64bit': {
                url: `https://github.com/margrop/wrong-notebook/releases/download/v${cleanVersion}/${winPortableFileName(cleanVersion)}#/WrongNotebook.exe`,
                hash,
            },
        },
        shortcuts: [
            ['WrongNotebook.exe', 'WrongNotebook'],
        ],
        checkver: {
            github: 'https://github.com/margrop/wrong-notebook',
        },
        autoupdate: {
            architecture: {
                '64bit': {
                    url: 'https://github.com/margrop/wrong-notebook/releases/download/v$version/WrongNotebook-Win-Portable-$version-x64.exe#/WrongNotebook.exe',
                    hash: {
                        url: '$baseurl/SHA256SUMS.txt',
                    },
                },
            },
        },
    };
    return `${JSON.stringify(manifest, null, 2)}\n`;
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
        console.error('Usage: node scripts/package/scoop-manifest.mjs --version <ver> --checksums <SHA256SUMS.txt> [--output <path>]');
        process.exit(1);
    }
    const content = fs.readFileSync(checksums, 'utf8');
    const resolved = resolveWinPortableChecksum(version, content);
    const json = renderScoopManifest(resolved);
    if (output) {
        fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
        fs.writeFileSync(output, json, 'utf8');
    } else {
        process.stdout.write(json);
    }
}
