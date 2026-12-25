#!/usr/bin/env node
/**
 * 根据 Debian/Ubuntu .deb 安装包生成标准 APT 仓库索引文件（Packages、Packages.gz、Release）。
 * 用法：
 *   node scripts/package/apt-repo.mjs \
 *     --version 2026.12.20 \
 *     --amd64-deb debs/WrongNotebook-Linux-2026.12.20-amd64.deb \
 *     --arm64-deb debs/WrongNotebook-Linux-2026.12.20-arm64.deb \
 *     --output-dir pages/apt
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const SHA256_RE = /^[0-9a-f]{64}$/;

/** 格式化单条 Packages 索引段：保留 control 字段，统一写入 Filename / Size / SHA256 */
export function renderPackagesEntry(controlText, { filename, size, sha256 }) {
    const hash = String(sha256 || '').toLowerCase();
    if (!SHA256_RE.test(hash)) throw new Error(`Invalid sha256: ${sha256}`);
    if (!Number.isInteger(size) || size <= 0) throw new Error(`Invalid size: ${size}`);
    if (!filename || /\s/.test(filename)) throw new Error(`Invalid filename: ${filename}`);

    const lines = String(controlText || '').replace(/\r\n/g, '\n').trimEnd().split('\n');
    const kept = [];
    let descriptionStart = -1;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (/^(Filename|Size|MD5sum|SHA1|SHA256):/i.test(line)) continue;
        if (/^Description:/i.test(line) && descriptionStart === -1) {
            descriptionStart = kept.length;
        }
        kept.push(line);
    }

    const meta = [
        `Filename: ${filename}`,
        `Size: ${size}`,
        `SHA256: ${hash}`,
    ];
    if (descriptionStart === -1) {
        kept.push(...meta);
    } else {
        kept.splice(descriptionStart, 0, ...meta);
    }
    return `${kept.join('\n')}\n\n`;
}

/** 渲染 dists/stable/Release 文件 */
export function renderReleaseFile(indexFiles, date = new Date()) {
    const sorted = [...indexFiles].sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    const md5Lines = [];
    const sha256Lines = [];
    for (const file of sorted) {
        const buf = Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content, 'utf8');
        const md5 = crypto.createHash('md5').update(buf).digest('hex');
        const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
        const sizeStr = String(buf.length).padStart(16, ' ');
        md5Lines.push(` ${md5} ${sizeStr} ${file.relativePath}`);
        sha256Lines.push(` ${sha256} ${sizeStr} ${file.relativePath}`);
    }

    return [
        'Origin: WrongNotebook',
        'Label: WrongNotebook',
        'Suite: stable',
        'Codename: stable',
        `Date: ${date.toUTCString()}`,
        'Architectures: amd64 arm64',
        'Components: main',
        'Description: Official APT repository for WrongNotebook',
        'MD5Sum:',
        ...md5Lines,
        'SHA256:',
        ...sha256Lines,
        '',
    ].join('\n');
}

/** 将多架构 Packages、Packages.gz 与 Release 写入输出目录 */
export function writeAptRepository({ outputDir, packages, date = new Date() }) {
    const distRoot = path.join(path.resolve(outputDir), 'dists', 'stable');
    const indexFiles = [];

    for (const pkg of packages) {
        const entry = renderPackagesEntry(pkg.control, {
            filename: pkg.filename,
            size: pkg.size,
            sha256: pkg.sha256,
        });
        const rawBuf = Buffer.from(entry, 'utf8');
        const gzBuf = zlib.gzipSync(rawBuf);
        const relDir = `main/binary-${pkg.arch}`;
        const absDir = path.join(distRoot, relDir);
        fs.mkdirSync(absDir, { recursive: true });
        fs.writeFileSync(path.join(absDir, 'Packages'), rawBuf);
        fs.writeFileSync(path.join(absDir, 'Packages.gz'), gzBuf);
        indexFiles.push(
            { relativePath: `${relDir}/Packages`, content: rawBuf },
            { relativePath: `${relDir}/Packages.gz`, content: gzBuf },
        );
    }

    const releaseText = renderReleaseFile(indexFiles, date);
    fs.mkdirSync(distRoot, { recursive: true });
    fs.writeFileSync(path.join(distRoot, 'Release'), releaseText, 'utf8');
    return { distRoot, releaseText };
}

function inspectDeb(debPath, arch) {
    const absPath = path.resolve(debPath);
    const control = execFileSync('dpkg-deb', ['-f', absPath], { encoding: 'utf8' });
    const buf = fs.readFileSync(absPath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const fileName = path.basename(absPath);
    return {
        arch,
        control,
        filename: `pool/main/w/wrong-notebook-desktop/${fileName}`,
        size: buf.length,
        sha256,
    };
}

function parseArgs(argv) {
    const options = {};
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--amd64-deb' || arg === '--arm64-deb' || arg === '--output-dir') {
            options[arg.slice(2)] = argv[++i];
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
    const { 'amd64-deb': amd64Deb, 'arm64-deb': arm64Deb, 'output-dir': outputDir } = parseArgs(process.argv.slice(2));
    if (!amd64Deb || !arm64Deb || !outputDir) {
        console.error('Usage: node scripts/package/apt-repo.mjs --amd64-deb <path> --arm64-deb <path> --output-dir <apt-dir>');
        process.exit(1);
    }
    writeAptRepository({
        outputDir,
        packages: [
            inspectDeb(amd64Deb, 'amd64'),
            inspectDeb(arm64Deb, 'arm64'),
        ],
    });
}
