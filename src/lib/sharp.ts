import "server-only";

import { createLogger } from "./logger";

const logger = createLogger("sharp");

export type Sharp = typeof import("sharp").default;

export type RuntimeVersions = Partial<NodeJS.ProcessVersions> & {
    electron?: string;
};

export interface SharpRuntimeContext {
    platform?: NodeJS.Platform;
    versions?: RuntimeVersions;
    env?: Record<string, string | undefined>;
}

/**
 * 判断当前运行时是否应跳过加载 sharp 原生模块。
 *
 * Linux 桌面端通过 Electron (`ELECTRON_RUN_AS_NODE=1`) 运行服务端进程；
 * Electron 在 Linux 上的预编译二进制与 sharp 预编译 libvips 存在原生运行时不兼容
 * （sharp 会输出 `[SharpElectronLinux]` 警告并触发 SIGSEGV/SIGABRT 导致整个服务进程崩溃）。
 * 因此在 Linux + Electron 环境下默认跳过 sharp 并安全降级；
 * 如自行重编译了兼容版本，可通过 `WN_ALLOW_LINUX_ELECTRON_SHARP=true` 显式放行。
 */
export function isSharpDisabledInRuntime(context: SharpRuntimeContext = {}): boolean {
    const platform = context.platform ?? process.platform;
    const versions: RuntimeVersions = context.versions ?? (process.versions as RuntimeVersions);
    const env = context.env ?? process.env;

    if (platform !== "linux" || !versions.electron) {
        return false;
    }

    return env.WN_ALLOW_LINUX_ELECTRON_SHARP?.trim().toLowerCase() !== "true";
}

let sharpLoading: Promise<Sharp | null> | undefined;

function resolveSharp(context: SharpRuntimeContext = {}): Promise<Sharp | null> {
    if (isSharpDisabledInRuntime(context)) {
        const platform = context.platform ?? process.platform;
        const versions: RuntimeVersions = context.versions ?? (process.versions as RuntimeVersions);
        logger.warn(
            { platform, electron: versions.electron },
            "Linux Electron runtime detected; skipping sharp to avoid native crash",
        );
        return Promise.resolve(null);
    }

    return import("sharp")
        .then((mod) => mod.default)
        .catch((error: unknown) => {
            logger.warn({ error }, "sharp is unavailable, falling back without native image processing");
            return null;
        });
}

/**
 * 按需安全加载 sharp：
 * - 在 Linux Electron 运行时直接返回 null，避免触发原生 ABI 冲突崩溃；
 * - 在缺少原生模块的平台（如安卓单机版）捕获异常并返回 null；
 * - 其余环境（标准 Node.js、Docker、macOS/Windows 桌面端）正常加载并缓存。
 */
export function loadSharp(context?: SharpRuntimeContext): Promise<Sharp | null> {
    if (context) {
        return resolveSharp(context);
    }
    sharpLoading ??= resolveSharp();
    return sharpLoading;
}

/** 仅供单元测试重置缓存 */
export function resetSharpLoaderForTest(): void {
    sharpLoading = undefined;
}
