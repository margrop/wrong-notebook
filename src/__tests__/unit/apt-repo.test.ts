/**
 * APT 仓库索引生成脚本测试：Packages 条目格式化、Release 校验和与目录写入
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
    renderPackagesEntry,
    renderReleaseFile,
    writeAptRepository,
} from '../../../scripts/package/apt-repo.mjs';

const AMD64_SHA = 'd8c7d50a53cf76678bad569598494599872a09733ee1d54d998e40a016b550d6';
const ARM64_SHA = '537bc846479dcb4161af6bf964d04d4e5ceef55e4d974bef9c6781b7a66e7b8a';

const sampleControl = (arch: string) => [
    'Package: wrong-notebook-desktop',
    'Version: 2026.12.20',
    `Architecture: ${arch}`,
    'Depends: libnss3, libgtk-3-0',
    'Description: 小马错题本',
    ' 错题本桌面版：内置服务端，开箱即用',
].join('\n');

const tempDirs: string[] = [];

afterEach(() => {
    while (tempDirs.length) {
        fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
});

describe('apt-repo generator', () => {
    it('在 Description 之前插入 Filename、Size 与 SHA256', () => {
        const entry = renderPackagesEntry(sampleControl('amd64'), {
            filename: 'pool/main/w/wrong-notebook-desktop/WrongNotebook-Linux-2026.12.20-amd64.deb',
            size: 136545096,
            sha256: AMD64_SHA,
        });

        expect(entry).toContain('Filename: pool/main/w/wrong-notebook-desktop/WrongNotebook-Linux-2026.12.20-amd64.deb\n');
        expect(entry).toContain('Size: 136545096\n');
        expect(entry).toContain(`SHA256: ${AMD64_SHA}\nDescription: 小马错题本`);
        expect(entry.endsWith('\n\n')).toBe(true);
    });

    it('生成包含 MD5Sum 和 SHA256 列表的 Release 文件', () => {
        const release = renderReleaseFile(
            [{ relativePath: 'main/binary-amd64/Packages', content: 'Package: wrong-notebook-desktop\n' }],
            new Date('2026-12-26T00:00:00Z'),
        );

        expect(release).toContain('Suite: stable\nCodename: stable');
        expect(release).toContain('Date: Sat, 26 Dec 2026 00:00:00 GMT');
        expect(release).toContain('Architectures: amd64 arm64');
        expect(release).toContain('MD5Sum:');
        expect(release).toContain('SHA256:');
        expect(release).toContain('main/binary-amd64/Packages');
    });

    it('写入 amd64 与 arm64 的 Packages、Packages.gz 和 Release 文件', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apt-repo-test-'));
        tempDirs.push(dir);

        const { distRoot } = writeAptRepository({
            outputDir: dir,
            packages: [
                {
                    arch: 'amd64',
                    control: sampleControl('amd64'),
                    filename: 'pool/main/w/wrong-notebook-desktop/WrongNotebook-Linux-2026.12.20-amd64.deb',
                    size: 136545096,
                    sha256: AMD64_SHA,
                },
                {
                    arch: 'arm64',
                    control: sampleControl('arm64'),
                    filename: 'pool/main/w/wrong-notebook-desktop/WrongNotebook-Linux-2026.12.20-arm64.deb',
                    size: 129855900,
                    sha256: ARM64_SHA,
                },
            ],
            date: new Date('2026-12-26T00:00:00Z'),
        });

        const amd64Raw = fs.readFileSync(path.join(distRoot, 'main/binary-amd64/Packages'), 'utf8');
        const amd64Gz = zlib.gunzipSync(fs.readFileSync(path.join(distRoot, 'main/binary-amd64/Packages.gz'))).toString('utf8');
        expect(amd64Gz).toBe(amd64Raw);

        const release = fs.readFileSync(path.join(distRoot, 'Release'), 'utf8');
        expect(release).toContain('main/binary-amd64/Packages');
        expect(release).toContain('main/binary-amd64/Packages.gz');
        expect(release).toContain('main/binary-arm64/Packages');
        expect(release).toContain('main/binary-arm64/Packages.gz');
    });
});
