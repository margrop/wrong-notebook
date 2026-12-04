/**
 * 跨平台安全原子写：先写同目录唯一临时文件，再改名替换目标文件。
 *
 * Windows NTFS 上杀毒扫描或并发读取会让 rename 短暂失败（EPERM/EBUSY/EACCES），
 * 这里按有限次数重试；最终失败时抛出原错误，并清理临时文件，避免 config 目录残留。
 * 配置文件与一次性轮换的 MiniMax OAuth 凭据共用，保证 refresh token 刷新后能可靠落盘。
 */

import "server-only";

import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";

/** 瞬时重命名错误的重试上限（不含首次尝试） */
export const MAX_ATOMIC_RENAME_RETRIES = 5;
const RENAME_RETRY_DELAY_MS = 50;
const TRANSIENT_RENAME_CODES: Record<string, true> = { EPERM: true, EBUSY: true, EACCES: true };

export interface AtomicWriteOptions {
    /** 目标文件权限，默认 0o600 */
    mode?: number;
    /** 目录不存在时创建，并按该权限收紧；默认 0o700 */
    directoryMode?: number;
}

/** 同步等待：写入在主线程，重试间隔必须短且不能引入异步时序 */
function sleepSync(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** 是否为 NTFS 瞬时重命名错误；按 code 判断，不依赖错误类 */
function isTransientRenameError(error: unknown): boolean {
    if (typeof error !== "object" || error === null || !("code" in error)) return false;
    return typeof error.code === "string" && TRANSIENT_RENAME_CODES[error.code] === true;
}

function renameWithRetry(tmp: string, file: string): void {
    let lastError: unknown;
    for (let attempt = 0; attempt <= MAX_ATOMIC_RENAME_RETRIES; attempt += 1) {
        try {
            fs.renameSync(tmp, file);
            return;
        } catch (error) {
            lastError = error;
            if (attempt === MAX_ATOMIC_RENAME_RETRIES || !isTransientRenameError(error)) break;
            sleepSync(RENAME_RETRY_DELAY_MS);
        }
    }
    throw lastError ?? new Error("ATOMIC_RENAME_FAILED");
}

/**
 * 原子写入文本文件；失败时不残留临时文件。
 * 目录在写入前创建并按 directoryMode 收紧，文件写入后按 mode 设置权限。
 */
export function writeFileAtomicSync(file: string, content: string, options: AtomicWriteOptions = {}): void {
    const mode = options.mode ?? 0o600;
    const directoryMode = options.directoryMode ?? 0o700;
    const directory = path.dirname(file);
    // 唯一后缀避免同进程并发写入互相覆盖
    const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    fs.mkdirSync(directory, { recursive: true, mode: directoryMode });
    fs.chmodSync(directory, directoryMode);
    try {
        fs.writeFileSync(tmp, content, { mode });
        fs.chmodSync(tmp, mode);
        renameWithRetry(tmp, file);
    } finally {
        // 写入或改名失败时清理临时文件，不污染目录
        try {
            fs.rmSync(tmp, { force: true });
        } catch {
            // 清理失败不影响主流程，临时文件仍可被后续排查
        }
    }
}
