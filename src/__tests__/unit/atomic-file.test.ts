/**
 * 跨平台原子写：唯一临时名、权限、Windows 瞬时 rename 重试与失败清理
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import { MAX_ATOMIC_RENAME_RETRIES, writeFileAtomicSync } from '@/lib/atomic-file';

vi.mock('fs', () => {
    const mocked = {
        mkdirSync: vi.fn(),
        chmodSync: vi.fn(),
        writeFileSync: vi.fn(),
        renameSync: vi.fn(),
        rmSync: vi.fn(),
    };
    return { default: mocked, ...mocked };
});

describe('writeFileAtomicSync', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('写唯一临时文件后改名替换，设置 0600 权限并清理临时文件', () => {
        writeFileAtomicSync('/tmp/config/app-config.json', '{"a":1}', { mode: 0o600, directoryMode: 0o700 });

        const tmp = vi.mocked(fs.writeFileSync).mock.calls[0][0] as string;
        expect(tmp).toMatch(new RegExp(`^/tmp/config/app-config\\.json\\.${process.pid}\\.[0-9a-f-]{36}\\.tmp$`));
        expect(fs.writeFileSync).toHaveBeenCalledWith(tmp, '{"a":1}', { mode: 0o600 });
        expect(fs.renameSync).toHaveBeenCalledWith(tmp, '/tmp/config/app-config.json');
        expect(fs.rmSync).toHaveBeenCalledWith(tmp, { force: true });
        expect(fs.chmodSync).toHaveBeenCalledWith('/tmp/config', 0o700);
        expect(fs.chmodSync).toHaveBeenCalledWith(tmp, 0o600);
    });

    it('rename 遇 EPERM/EBUSY 时重试成功并清理临时文件', () => {
        vi.mocked(fs.renameSync)
            .mockImplementationOnce(() => {
                throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
            })
            .mockImplementationOnce(() => {
                throw Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' });
            });

        writeFileAtomicSync('/tmp/config/minimax-code.json', '{}');

        expect(fs.renameSync).toHaveBeenCalledTimes(3);
        const tmp = vi.mocked(fs.writeFileSync).mock.calls[0][0] as string;
        expect(fs.rmSync).toHaveBeenCalledWith(tmp, { force: true });
    });

    it('rename 持续失败时按上限重试、抛出原错误并清理临时文件', () => {
        vi.mocked(fs.renameSync).mockImplementation(() => {
            throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
        });

        expect(() => writeFileAtomicSync('/tmp/config/minimax-code.json', '{}')).toThrow('EPERM');
        expect(fs.renameSync).toHaveBeenCalledTimes(1 + MAX_ATOMIC_RENAME_RETRIES);
        const tmp = vi.mocked(fs.writeFileSync).mock.calls[0][0] as string;
        expect(fs.rmSync).toHaveBeenCalledWith(tmp, { force: true });
    });
});
