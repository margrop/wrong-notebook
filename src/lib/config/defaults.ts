import { normalizeThinkingPolicy } from '../ai/thinking-level';
import { DEFAULT_TIME_ZONE } from '../date-time';
import { DEFAULT_QUESTION_NUMBERING } from "../seq-no/seq-no-format";
import { parseConcurrencyLimit } from '../ai-concurrency-limit';
import { VENDOR_PROVIDER_IDS, VENDOR_PRESETS } from '../ai/vendor-presets';
import { CLOUD_TTS_PROVIDERS, isTtsMode } from '../tts/constants';
import type { AppConfig } from './types';
import type { VendorConfigs } from './types';
import type { TtsConfig } from '../tts/constants';
import type { TelemetryConfig } from './types';

/** 每日额度只接受非负整数，其余取值视为不限制 */
export function parseDailyLimit(value: unknown): number {
    const limit = typeof value === 'number' ? value : Number(value);
    return Number.isInteger(limit) && limit > 0 ? limit : 0;
}

export const DEFAULT_CONFIG: AppConfig = {
    aiProvider: (process.env.AI_PROVIDER as AppConfig['aiProvider']) || 'minimax',
    // 默认关闭注册，避免公网部署时陌生人注册并消耗 AI 额度；管理员可在用户管理中开启
    allowRegistration: process.env.ALLOW_REGISTRATION === 'true',
    aiDailyLimit: parseDailyLimit(process.env.AI_DAILY_LIMIT),
    aiConcurrencyLimit: parseConcurrencyLimit(process.env.AI_CONCURRENCY_LIMIT),
    timeZone: DEFAULT_TIME_ZONE,
    questionNumbering: DEFAULT_QUESTION_NUMBERING,
    // 配图比对校正默认关闭，避免重绘后额外的带图片 AI 调用；管理员可在「设置 → 通用」开启
    figureReview: process.env.FIGURE_REVIEW === 'true',
    // 学生端答案与解析默认折叠，避免直接看到解析；管理员可在「设置 → 通用」关闭
    collapseAnswersForStudents: true,
    studentFocusMode: false,
    openai: {
        instances: process.env.OPENAI_API_KEY ? [{
            id: 'env-default',
            name: 'Default (ENV)',
            apiKey: process.env.OPENAI_API_KEY,
            baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
            model: process.env.OPENAI_MODEL || 'gpt-6.2-sol',
        }] : [],
        activeInstanceId: process.env.OPENAI_API_KEY ? 'env-default' : undefined,
    },
    gemini: {
        apiKey: process.env.GOOGLE_API_KEY,
        baseUrl: process.env.GEMINI_BASE_URL,
        model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
    },
    azure: {
        apiKey: process.env.AZURE_OPENAI_API_KEY,
        endpoint: process.env.AZURE_OPENAI_ENDPOINT,
        deploymentName: process.env.AZURE_OPENAI_DEPLOYMENT,
        apiVersion: process.env.AZURE_OPENAI_API_VERSION || '2024-02-15-preview',
        model: process.env.AZURE_OPENAI_MODEL || 'gpt-6.2-sol',
    },
    anthropic: {
        apiKey: process.env.ANTHROPIC_API_KEY,
        baseUrl: process.env.ANTHROPIC_BASE_URL,
        model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    },
    minimaxCode: {
        model: process.env.MINIMAX_CODE_MODEL,
        autoCheckin: process.env.MINIMAX_CODE_AUTO_CHECKIN !== 'false',
    },
    minimaxCodeGlobal: {
        model: process.env.MINIMAX_CODE_GLOBAL_MODEL,
        autoCheckin: process.env.MINIMAX_CODE_GLOBAL_AUTO_CHECKIN !== 'false',
    },
    // 动画语音讲解默认用浏览器本地语音；TTS_MODE 为 minimax、qwen 等时改用云端语音合成
    tts: {
        mode: isTtsMode(process.env.TTS_MODE) ? process.env.TTS_MODE : 'browser',
        // 火山引擎豆包语音的 Key 与火山方舟不同，单独配置
        volcengine: { apiKey: process.env.VOLCENGINE_TTS_API_KEY },
    },
    ...Object.fromEntries(VENDOR_PROVIDER_IDS.map((id) => {
        const prefix = VENDOR_PRESETS[id].envPrefix;
        return [id, {
            apiKey: process.env[`${prefix}_API_KEY`],
            baseUrl: process.env[`${prefix}_BASE_URL`],
            model: process.env[`${prefix}_MODEL`],
        }];
    })),
    // 识别与分析默认都跟随 aiProvider，不启用备用渠道；模型留空表示跟随渠道默认模型
    routing: { vision: '', visionModel: '', text: '', textModel: '', fallback: '', fallbackModel: '' },
    thinking: { strategy: 'channel' },
    prompts: {
        analyze: '',
        similar: '',
        reanswer: '',
        teachingRules: {},
    },
    timeouts: {
        analyze: 180000,
    },
};

// 合并各国产大模型渠道的配置，保证每个渠道都有对象
export function mergeVendorConfigs(base: Partial<AppConfig>, override: Partial<AppConfig>): VendorConfigs {
    return Object.fromEntries(VENDOR_PROVIDER_IDS.map((id) => [id, { ...base[id], ...override[id] }]));
}

export const DEFAULT_TELEMETRY_CONFIG: Required<TelemetryConfig> = {
    recording: false,
    errors: true,
    forwarding: false,
    endpoint: '',
    retentionDays: 30,
    noticeDismissedAt: null,
    lastFlushAt: null,
};

/** 本地记录保留天数限制在 1–365，非法值回落到默认 30 天 */
export function clampRetentionDays(value: unknown): number {
    const days = typeof value === 'number' ? Math.round(value) : NaN;
    if (!Number.isFinite(days)) return DEFAULT_TELEMETRY_CONFIG.retentionDays;
    return Math.min(365, Math.max(1, days));
}

/** 遥测设置逐项合并，缺省字段取默认值 */
export function mergeTelemetryConfig(base: TelemetryConfig | undefined, override: TelemetryConfig | undefined): Required<TelemetryConfig> {
    const merged = { ...DEFAULT_TELEMETRY_CONFIG, ...base, ...override };
    return { ...merged, retentionDays: clampRetentionDays(merged.retentionDays) };
}

/** 朗读方式与各云端语音的设置分别合并 */
export function mergeTtsConfig(base: TtsConfig | undefined, override: TtsConfig | undefined): TtsConfig {
    return {
        mode: override?.mode ?? base?.mode ?? 'browser',
        ...Object.fromEntries(CLOUD_TTS_PROVIDERS.map((id) => [id, { ...base?.[id], ...override?.[id] }])),
    };
}

/** 渠道分工逐项合并，空字符串表示跟随默认渠道或默认模型 */
export function mergeRoutingConfig(base: AppConfig['routing'], override: AppConfig['routing']): NonNullable<AppConfig['routing']> {
    return {
        vision: override?.vision ?? base?.vision ?? '',
        visionModel: override?.visionModel ?? base?.visionModel ?? '',
        text: override?.text ?? base?.text ?? '',
        textModel: override?.textModel ?? base?.textModel ?? '',
        fallback: override?.fallback ?? base?.fallback ?? '',
        fallbackModel: override?.fallbackModel ?? base?.fallbackModel ?? '',
    };
}

/** 思考策略合并：传入新配置时规范化覆盖，缺省保留旧配置 */
export function mergeThinkingConfig(base: AppConfig['thinking'], override: AppConfig['thinking']): NonNullable<AppConfig['thinking']> {
    if (override === undefined) return normalizeThinkingPolicy(base);
    return normalizeThinkingPolicy(override);
}
