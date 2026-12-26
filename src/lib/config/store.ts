import "server-only";

import fs from 'fs';
import path from 'path';
import { writeFileAtomicSync, MAX_ATOMIC_RENAME_RETRIES } from '../atomic-file';
import { createLogger } from '../logger';
import { DEFAULT_QUESTION_NUMBERING, isQuestionNumbering } from "../seq-no/seq-no-format";
import type { QuestionNumbering } from "../seq-no/seq-no-format";
import { DEFAULT_TIME_ZONE, isValidTimeZone } from '../date-time';
import type { AppConfig } from './types';
import { DEFAULT_CONFIG, mergeRoutingConfig, mergeThinkingConfig, mergeTelemetryConfig, mergeTtsConfig, mergeVendorConfigs } from './defaults';
import { isLegacyOpenAIConfig, migrateOpenAIConfig } from './legacy';

const logger = createLogger('config');

interface ConfigCacheEntry {
    filePath: string;
    mtimeMs: number;
    size: number;
    config: AppConfig;
}

let configCache: ConfigCacheEntry | null = null;
const securedPaths = new Set<string>();
let writeLockChain: Promise<unknown> = Promise.resolve();

/** 清除内存缓存（主要用于测试或外部强制刷新） */
export function invalidateAppConfigCache(): void {
    configCache = null;
}

// 安装包（npm、桌面端、飞牛OS）通过 CONFIG_DIR 把配置放到用户数据目录，默认仍为 ./config；
// 每次调用时计算，与 initial-admin、setup-token 一致
function configFilePath(): string {
    return path.join(process.env.CONFIG_DIR || path.join(process.cwd(), 'config'), 'app-config.json');
}

function statConfigFile(file: string): { mtimeMs: number; size: number } | null | undefined {
    if (typeof fs.statSync !== 'function') return undefined;
    try {
        const stat = fs.statSync(file);
        if (stat && typeof stat.mtimeMs === 'number' && typeof stat.size === 'number') {
            return { mtimeMs: stat.mtimeMs, size: stat.size };
        }
        return undefined;
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
        throw error;
    }
}

/** 仅在首次读取某路径时加固权限，避免高频读取重复触发同步 chmodSync */
function ensureConfigPermissionsOnce(file: string): void {
    if (securedPaths.has(file)) return;
    try {
        fs.chmodSync(file, 0o600);
        securedPaths.add(file);
    } catch (error) {
        logger.warn({ error }, 'Failed to secure config file permissions');
    }
}

/** 读取配置文件；文件不存在时返回 null（直接读取并处理 ENOENT，避免先判断再读取之间文件被改动） */
function readConfigFile(file: string): string | null {
    try {
        const content = fs.readFileSync(file, 'utf-8');
        ensureConfigPermissionsOnce(file);
        return content;
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
        throw error;
    }
}

/** Windows NTFS 上杀毒扫描或并发读取可能让 rename 短暂失败，按次数与间隔重试 */
export const MAX_CONFIG_RENAME_RETRIES = MAX_ATOMIC_RENAME_RETRIES;

/** 先写临时文件再改名替换，避免其他请求读到写了一半的配置 */
function writeConfigFile(config: unknown): void {
    const file = configFilePath();
    writeFileAtomicSync(file, JSON.stringify(config, null, 2), { mode: 0o600, directoryMode: 0o700 });
    securedPaths.add(file);
}

function cloneConfig(config: AppConfig): AppConfig {
    return structuredClone(config);
}

export function getAppConfig(): AppConfig {
    const file = configFilePath();
    let stat: { mtimeMs: number; size: number } | null | undefined;
    try {
        stat = statConfigFile(file);
    } catch (error) {
        logger.error({ error }, 'Failed to stat config file');
        return DEFAULT_CONFIG;
    }

    if (stat === null) {
        if (configCache?.filePath === file) configCache = null;
        return DEFAULT_CONFIG;
    }

    if (stat && configCache && configCache.filePath === file && configCache.mtimeMs === stat.mtimeMs && configCache.size === stat.size) {
        return cloneConfig(configCache.config);
    }

    let fileContent: string | null;
    try {
        fileContent = readConfigFile(file);
    } catch (error) {
        logger.error({ error }, 'Failed to read config file');
        return DEFAULT_CONFIG;
    }
    if (fileContent !== null) {
        try {
            const userConfig = JSON.parse(fileContent);

            // 检测并迁移旧版 OpenAI 配置
            let openaiConfig = userConfig.openai;
            if (isLegacyOpenAIConfig(userConfig.openai)) {
                logger.info('Detected legacy OpenAI config, migrating to multi-instance format...');
                openaiConfig = migrateOpenAIConfig(userConfig.openai);
                const migratedConfig = {
                    ...userConfig,
                    openai: openaiConfig,
                };
                writeConfigFile(migratedConfig);
                try {
                    stat = statConfigFile(file);
                } catch {
                    stat = undefined;
                }
                logger.info('Legacy OpenAI config migrated successfully');
            }

            const merged: AppConfig = {
                ...DEFAULT_CONFIG,
                ...userConfig,
                timeZone: isValidTimeZone(userConfig.timeZone) ? userConfig.timeZone.trim() : DEFAULT_TIME_ZONE,
                openai: {
                    instances: openaiConfig?.instances || DEFAULT_CONFIG.openai?.instances || [],
                    activeInstanceId: openaiConfig?.activeInstanceId || DEFAULT_CONFIG.openai?.activeInstanceId,
                },
                gemini: { ...DEFAULT_CONFIG.gemini, ...userConfig.gemini },
                azure: { ...DEFAULT_CONFIG.azure, ...userConfig.azure },
                anthropic: { ...DEFAULT_CONFIG.anthropic, ...userConfig.anthropic },
                minimaxCode: { ...DEFAULT_CONFIG.minimaxCode, ...userConfig.minimaxCode },
                minimaxCodeGlobal: { ...DEFAULT_CONFIG.minimaxCodeGlobal, ...userConfig.minimaxCodeGlobal },
                ...mergeVendorConfigs(DEFAULT_CONFIG, userConfig),
                routing: mergeRoutingConfig(DEFAULT_CONFIG.routing, userConfig.routing),
                thinking: mergeThinkingConfig(DEFAULT_CONFIG.thinking, userConfig.thinking),
                prompts: { ...DEFAULT_CONFIG.prompts, ...userConfig.prompts },
                timeouts: { ...DEFAULT_CONFIG.timeouts, ...userConfig.timeouts },
                tts: mergeTtsConfig(DEFAULT_CONFIG.tts, userConfig.tts),
                eula: { ...userConfig.eula },
                telemetry: mergeTelemetryConfig(undefined, userConfig.telemetry),
            };

            if (stat) {
                configCache = { filePath: file, mtimeMs: stat.mtimeMs, size: stat.size, config: cloneConfig(merged) };
            }
            return merged;
        } catch (error) {
            logger.error({ error }, 'Failed to read config file');
            return DEFAULT_CONFIG;
        }
    }
    return DEFAULT_CONFIG;
}

export function updateAppConfig(newConfig: Partial<AppConfig>) {
    if (newConfig.timeZone !== undefined && !isValidTimeZone(newConfig.timeZone)) {
        throw new Error('INVALID_TIME_ZONE');
    }
    const currentConfig = getAppConfig();
    const updatedConfig: AppConfig = {
        ...currentConfig,
        ...newConfig,
        timeZone: newConfig.timeZone?.trim() ?? currentConfig.timeZone ?? DEFAULT_TIME_ZONE,
        openai: {
            instances: newConfig.openai?.instances ?? currentConfig.openai?.instances ?? [],
            activeInstanceId: newConfig.openai?.activeInstanceId ?? currentConfig.openai?.activeInstanceId,
        },
        gemini: { ...currentConfig.gemini, ...newConfig.gemini },
        azure: { ...currentConfig.azure, ...newConfig.azure },
        anthropic: { ...currentConfig.anthropic, ...newConfig.anthropic },
        minimaxCode: { ...currentConfig.minimaxCode, ...newConfig.minimaxCode },
        minimaxCodeGlobal: { ...currentConfig.minimaxCodeGlobal, ...newConfig.minimaxCodeGlobal },
        ...mergeVendorConfigs(currentConfig, newConfig),
        routing: mergeRoutingConfig(currentConfig.routing, newConfig.routing),
        thinking: mergeThinkingConfig(currentConfig.thinking, newConfig.thinking),
        prompts: { ...currentConfig.prompts, ...newConfig.prompts },
        timeouts: { ...currentConfig.timeouts, ...newConfig.timeouts },
        tts: mergeTtsConfig(currentConfig.tts, newConfig.tts),
        eula: { ...currentConfig.eula, ...newConfig.eula },
        telemetry: mergeTelemetryConfig(currentConfig.telemetry, newConfig.telemetry),
    };

    try {
        writeConfigFile(updatedConfig);
        const file = configFilePath();
        const stat = statConfigFile(file);
        configCache = stat ? { filePath: file, mtimeMs: stat.mtimeMs, size: stat.size, config: cloneConfig(updatedConfig) } : null;
        return updatedConfig;
    } catch (error) {
        configCache = null;
        logger.error({ error }, 'Failed to write config file');
        throw error;
    }
}

/**
 * 串行化异步「读-改-写」配置更新，防止多个异步请求交错读取旧配置并互相覆盖（Lost Update）。
 */
export async function updateAppConfigLocked(
    updater: (current: AppConfig) => Partial<AppConfig> | Promise<Partial<AppConfig>>,
): Promise<AppConfig> {
    const run = async (): Promise<AppConfig> => {
        const current = getAppConfig();
        const patch = await updater(current);
        return updateAppConfig(patch);
    };
    const next = writeLockChain.then(run, run);
    writeLockChain = next.catch(() => undefined);
    return next;
}

export function getAppTimeZone(): string {
    return getAppConfig().timeZone || DEFAULT_TIME_ZONE;
}

/** 题目编号显示方式；配置缺失或非法时按默认（6 位随机 ID） */
export function getQuestionNumbering(): QuestionNumbering {
    const value = getAppConfig().questionNumbering;
    return isQuestionNumbering(value) ? value : DEFAULT_QUESTION_NUMBERING;
}
