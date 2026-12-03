import "server-only";

import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { createLogger } from '../logger';
import { DEFAULT_QUESTION_NUMBERING, isQuestionNumbering } from "../seq-no/seq-no-format";
import type { QuestionNumbering } from "../seq-no/seq-no-format";
import { DEFAULT_TIME_ZONE, isValidTimeZone } from '../date-time';
import type { AppConfig } from './types';
import { DEFAULT_CONFIG, mergeRoutingConfig, mergeTelemetryConfig, mergeTtsConfig, mergeVendorConfigs } from './defaults';
import { isLegacyOpenAIConfig, migrateOpenAIConfig } from './legacy';

const logger = createLogger('config');

// 安装包（npm、桌面端、飞牛OS）通过 CONFIG_DIR 把配置放到用户数据目录，默认仍为 ./config；
// 每次调用时计算，与 initial-admin、setup-token 一致
function configFilePath(): string {
    return path.join(process.env.CONFIG_DIR || path.join(process.cwd(), 'config'), 'app-config.json');
}

/** 读取配置文件；文件不存在时返回 null（直接读取并处理 ENOENT，避免先判断再读取之间文件被改动） */
function readConfigFile(): string | null {
    try {
        const file = configFilePath();
        const content = fs.readFileSync(file, 'utf-8');
        // 配置中可能包含 API Key；升级时顺便修复旧版本或宽松 umask 留下的权限。
        try {
            fs.chmodSync(file, 0o600);
        } catch (error) {
            logger.warn({ error }, 'Failed to secure config file permissions');
        }
        return content;
    } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
        throw error;
    }
}

/** Windows NTFS 上杀毒扫描或并发读取可能让 rename 短暂失败，按次数与间隔重试 */
export const MAX_CONFIG_RENAME_RETRIES = 5;
const RENAME_RETRY_DELAY_MS = 50;
const TRANSIENT_RENAME_CODES: Record<string, true> = { EPERM: true, EBUSY: true, EACCES: true };

/** 同步等待：配置写入在主线程，重试间隔必须短且不能引入异步时序 */
function sleepSync(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function renameConfigFile(tmp: string, file: string): void {
    let lastError: NodeJS.ErrnoException | undefined;
    for (let attempt = 0; attempt <= MAX_CONFIG_RENAME_RETRIES; attempt += 1) {
        try {
            fs.renameSync(tmp, file);
            return;
        } catch (error) {
            lastError = error as NodeJS.ErrnoException;
            if (attempt === MAX_CONFIG_RENAME_RETRIES || !TRANSIENT_RENAME_CODES[lastError.code ?? '']) break;
            sleepSync(RENAME_RETRY_DELAY_MS);
        }
    }
    throw lastError ?? new Error('CONFIG_RENAME_FAILED');
}

/** 先写临时文件再改名替换，避免其他请求读到写了一半的配置 */
function writeConfigFile(config: unknown): void {
    const file = configFilePath();
    const directory = path.dirname(file);
    // 唯一后缀避免同进程并发写入互相覆盖
    const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    fs.chmodSync(directory, 0o700);
    try {
        fs.writeFileSync(tmp, JSON.stringify(config, null, 2), { mode: 0o600 });
        fs.chmodSync(tmp, 0o600);
        renameConfigFile(tmp, file);
    } finally {
        // 写入或改名失败时清理临时文件，不污染 config 目录
        try {
            fs.rmSync(tmp, { force: true });
        } catch {
            // 清理失败不影响主流程，临时文件仍可被后续排查
        }
    }
}

export function getAppConfig(): AppConfig {
    let fileContent: string | null;
    try {
        fileContent = readConfigFile();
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
                // 持久化迁移结果
                const migratedConfig = {
                    ...userConfig,
                    openai: openaiConfig,
                };
                writeConfigFile(migratedConfig);
                logger.info('Legacy OpenAI config migrated successfully');
            }

            // Merge with default to ensure all fields exist
            return {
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
                prompts: { ...DEFAULT_CONFIG.prompts, ...userConfig.prompts },
                timeouts: { ...DEFAULT_CONFIG.timeouts, ...userConfig.timeouts },
                tts: mergeTtsConfig(DEFAULT_CONFIG.tts, userConfig.tts),
                eula: { ...userConfig.eula },
                telemetry: mergeTelemetryConfig(undefined, userConfig.telemetry),
            };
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
    const updatedConfig = {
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
        prompts: { ...currentConfig.prompts, ...newConfig.prompts },
        timeouts: { ...currentConfig.timeouts, ...newConfig.timeouts },
        tts: mergeTtsConfig(currentConfig.tts, newConfig.tts),
        eula: { ...currentConfig.eula, ...newConfig.eula },
        telemetry: mergeTelemetryConfig(currentConfig.telemetry, newConfig.telemetry),
    };

    try {
        writeConfigFile(updatedConfig);
        return updatedConfig;
    } catch (error) {
        logger.error({ error }, 'Failed to write config file');
        throw error;
    }
}

export function getAppTimeZone(): string {
    return getAppConfig().timeZone || DEFAULT_TIME_ZONE;
}

/** 题目编号显示方式；配置缺失或非法时按默认（6 位随机 ID） */
export function getQuestionNumbering(): QuestionNumbering {
    const value = getAppConfig().questionNumbering;
    return isQuestionNumbering(value) ? value : DEFAULT_QUESTION_NUMBERING;
}
