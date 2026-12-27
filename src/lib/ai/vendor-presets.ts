/**
 * 内置 OpenAI 兼容渠道预设：官方渠道、本地服务和通用 Responses API。
 * 本文件不依赖 Node 模块，前端设置界面也会引用。
 */

import type { ThinkingLevel } from './thinking-level';

export interface VendorPreset {
    name: string;        // 中文界面的显示名称
    nameEn: string;      // 英文界面的显示名称
    baseUrl: string;     // 官方 OpenAI 兼容地址（国内站或国际站）
    model: string;       // 默认模型（当前最新、支持图片输入）
    envPrefix: string;   // 环境变量前缀：<PREFIX>_API_KEY / _BASE_URL / _MODEL
    consoleUrl: string;  // 获取 API Key 的控制台
    /** 本地服务不校验 Key 时使用的占位 API Key（如 Ollama 要求非空但忽略内容） */
    defaultApiKey?: string;
    /** 官方接入文档：国内站与国际站（只有一个入口时只填 cn 或 intl），以及获取 API Key 的说明和模型列表 */
    docs: { cn?: string; intl?: string; apiKey: string; models: string };
}

export const VENDOR_PRESETS = {
    minimax: {
        name: 'MiniMax',
        nameEn: 'MiniMax',
        baseUrl: 'https://api.minimax.cn/v1',
        model: 'DeepSeek-Flash',
        envPrefix: 'MINIMAX',
        consoleUrl: 'https://platform.minimax.cn',
        docs: { cn: 'https://platform.minimax.cn/docs/api-reference/api-overview', intl: 'https://platform.minimax.io/docs/api-reference/api-overview', apiKey: 'https://platform.minimax.cn/docs/guides/quickstart-preparation', models: 'https://platform.minimax.cn/docs/guides/models-intro' },
    },
    glm: {
        name: '智谱 GLM',
        nameEn: 'Zhipu GLM',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        model: 'glm-5.4',
        envPrefix: 'GLM',
        consoleUrl: 'https://open.bigmodel.cn',
        docs: { cn: 'https://docs.bigmodel.cn/cn/guide/start/quick-start', intl: 'https://docs.z.ai/guides/overview/quick-start', apiKey: 'https://docs.bigmodel.cn/cn/guide/start/quick-start', models: 'https://docs.bigmodel.cn/cn/guide/start/model-overview' },
    },
    deepseek: {
        name: 'DeepSeek',
        nameEn: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-flash',
        envPrefix: 'DEEPSEEK',
        consoleUrl: 'https://platform.deepseek.com',
        docs: { cn: 'https://api-docs.deepseek.com/zh-cn/', apiKey: 'https://api-docs.deepseek.com/zh-cn/', models: 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing' },
    },
    kimi: {
        name: 'Kimi',
        nameEn: 'Kimi',
        baseUrl: 'https://api.moonshot.cn/v1',
        model: 'kimi-k3.1-pro',
        envPrefix: 'KIMI',
        consoleUrl: 'https://platform.kimi.com',
        docs: { cn: 'https://platform.moonshot.cn/docs/introduction', intl: 'https://platform.moonshot.ai/docs/introduction', apiKey: 'https://platform.moonshot.cn/docs/introduction', models: 'https://platform.moonshot.cn/docs/pricing/chat' },
    },
    // 默认为百炼 Token Plan 专属地址（Key 以 sk-sp- 开头）；按量付费的 Key 改用 https://dashscope.aliyuncs.com/compatible-mode/v1
    qwen: {
        name: '千问 Qwen',
        nameEn: 'Qwen',
        baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
        model: 'qwen4-max',
        envPrefix: 'QWEN',
        consoleUrl: 'https://bailian.console.aliyun.com',
        docs: { cn: 'https://help.aliyun.com/zh/model-studio/token-plan-personal-quick-start', intl: 'https://www.alibabacloud.com/help/en/model-studio/token-plan-personal-quick-start', apiKey: 'https://help.aliyun.com/zh/model-studio/token-plan-personal-quick-start', models: 'https://help.aliyun.com/zh/model-studio/models' },
    },
    // 默认为 Step Plan 套餐地址（含语音合成）；按量付费改用 https://api.stepfun.com/v1，国际站为 https://api.stepfun.ai/v1
    stepfun: {
        name: '阶跃星辰 StepFun',
        nameEn: 'StepFun',
        baseUrl: 'https://api.stepfun.com/step_plan/v1',
        model: 'step-5',
        envPrefix: 'STEPFUN',
        consoleUrl: 'https://platform.stepfun.com',
        docs: { cn: 'https://platform.stepfun.com/docs/zh/guides/developer/openai', intl: 'https://platform.stepfun.ai/docs/en/guides/developer/openai', apiKey: 'https://platform.stepfun.com/docs/zh/guides/developer/openai', models: 'https://platform.stepfun.com/docs/zh/guides/models/list' },
    },
    mimo: {
        name: '小米 MiMo',
        nameEn: 'Xiaomi MiMo',
        baseUrl: 'https://api.xiaomimimo.com/v1',
        model: 'mimo-v2.6-pro',
        envPrefix: 'MIMO',
        consoleUrl: 'https://platform.xiaomimimo.com',
        docs: { cn: 'https://platform.xiaomimimo.com/#/docs/quick-start/first-api-call', apiKey: 'https://platform.xiaomimimo.com/#/docs/quick-start/first-api-call', models: 'https://platform.xiaomimimo.com/#/docs/quick-start/first-api-call' },
    },
    // 腾讯云 TokenHub（混元及聚合模型）；国际站（新加坡）为 https://tokenhub-intl.tencentmaas.com/v1
    hunyuan: {
        name: '腾讯混元（TokenHub）',
        nameEn: 'Tencent Hunyuan (TokenHub)',
        baseUrl: 'https://tokenhub.tencentmaas.com/v1',
        model: 'hy4',
        envPrefix: 'HUNYUAN',
        consoleUrl: 'https://console.cloud.tencent.com/tokenhub',
        docs: { cn: 'https://cloud.tencent.com/document/product/1729', intl: 'https://www.tencentcloud.com/document/product/1278', apiKey: 'https://cloud.tencent.com/document/product/1729', models: 'https://cloud.tencent.com/document/product/1729' },
    },
    qianfan: {
        name: '百度千帆（ERNIE）',
        nameEn: 'Baidu Qianfan (ERNIE)',
        baseUrl: 'https://qianfan.baidubce.com/v2',
        model: 'ernie-5.1',
        envPrefix: 'QIANFAN',
        consoleUrl: 'https://console.bce.baidu.com/qianfan',
        docs: { cn: 'https://cloud.baidu.com/doc/qianfan/index.html', apiKey: 'https://cloud.baidu.com/doc/qianfan/index.html', models: 'https://cloud.baidu.com/doc/qianfan/index.html' },
    },
    // 火山方舟（豆包大模型）；推荐 Agent Plan、Coding Plan 等套餐，套餐的接口地址以火山引擎控制台为准。国际站为 BytePlus ModelArk
    volcengine: {
        name: '火山引擎 豆包',
        nameEn: 'Volcengine Doubao',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        model: 'doubao-seed-evolving',
        envPrefix: 'VOLCENGINE',
        consoleUrl: 'https://console.volcengine.com/ark',
        docs: { cn: 'https://www.volcengine.com/docs/82379/1330626', intl: 'https://docs.byteplus.com/en/docs/ModelArk/1330626', apiKey: 'https://www.volcengine.com/docs/82379/1541594', models: 'https://www.volcengine.com/docs/82379/1330310' },
    },
    // 火山方舟 Agent Plan 套餐：专属地址与专属 API Key（在方舟控制台的 Agent Plan 管理页获取），套餐含豆包语音合成
    'volcengine-agent': {
        name: '火山引擎 Agent Plan',
        nameEn: 'Volcengine Agent Plan',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3',
        model: 'doubao-seed-evolving',
        envPrefix: 'VOLCENGINE_AGENT',
        consoleUrl: 'https://console.volcengine.com/ark',
        docs: { cn: 'https://ark.volcengine.com/region:cn-beijing/docs/82379/2160841?lang=zh', apiKey: 'https://ark.volcengine.com/region:cn-beijing/docs/82379/2160841?lang=zh', models: 'https://www.volcengine.com/docs/82379/2366394' },
    },
    // 火山方舟 Coding Plan 套餐：专属地址 /api/coding/v3（用 /api/v3 不计入套餐，会按量计费），套餐不含语音合成
    'volcengine-coding': {
        name: '火山引擎 Coding Plan',
        nameEn: 'Volcengine Coding Plan',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/coding/v3',
        model: 'doubao-seed-evolving',
        envPrefix: 'VOLCENGINE_CODING',
        consoleUrl: 'https://console.volcengine.com/ark',
        docs: { cn: 'https://www.volcengine.com/docs/82379/1928261', apiKey: 'https://www.volcengine.com/docs/82379/1928261', models: 'https://www.volcengine.com/docs/82379/1928261' },
    },
    // 同为火山方舟，面向新用户的免费推理额度：每个模型有免费 token，开启「安心体验模式」后额度用完自动暂停，不产生费用
    'volcengine-free': {
        name: '火山引擎（免费试用）',
        nameEn: 'Volcengine (free trial)',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        model: 'doubao-seed-evolving',
        envPrefix: 'VOLCENGINE_FREE',
        consoleUrl: 'https://console.volcengine.com/ark',
        docs: { cn: 'https://www.volcengine.com/docs/82379/1399514', apiKey: 'https://www.volcengine.com/docs/82379/1541594', models: 'https://www.volcengine.com/docs/82379/1330310' },
    },
    // 硅基流动中国站：OpenAI 兼容接口；默认使用免费的 GLM-Z1-9B-0414。
    // 免费对话模型只有文本输入，图片识别需另选付费视觉模型或把识别渠道设为其他渠道
    siliconflow: {
        name: '硅基流动 SiliconFlow',
        nameEn: 'SiliconFlow',
        baseUrl: 'https://api.siliconflow.cn/v1',
        model: 'THUDM/GLM-Z1-9B-0414',
        envPrefix: 'SILICONFLOW',
        consoleUrl: 'https://cloud.siliconflow.cn',
        docs: { cn: 'https://docs.siliconflow.cn/cn/userguide/quickstart', intl: 'https://docs.siliconflow.com/en/userguide/quickstart', apiKey: 'https://docs.siliconflow.cn/cn/userguide/quickstart', models: 'https://www.siliconflow.cn/pricing' },
    },
    // 硅基流动国际站：独立账号与地址，新用户有 $1 体验赠金；默认用便宜的视觉模型 Qwen3-VL-8B
    'siliconflow-global': {
        name: '硅基流动（国际站）',
        nameEn: 'SiliconFlow (international)',
        baseUrl: 'https://api.siliconflow.com/v1',
        model: 'Qwen/Qwen3-VL-8B-Instruct',
        envPrefix: 'SILICONFLOW_GLOBAL',
        consoleUrl: 'https://cloud.siliconflow.com',
        docs: { intl: 'https://docs.siliconflow.com/en/userguide/quickstart', apiKey: 'https://docs.siliconflow.com/en/userguide/quickstart', models: 'https://www.siliconflow.com/pricing' },
    },
    // 本地 Ollama：OpenAI 兼容接口；API Key 必须非空但本地服务不校验，模型需支持图片输入
    ollama: {
        name: 'Ollama（本地）',
        nameEn: 'Ollama (local)',
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen3-vl:8b',
        envPrefix: 'OLLAMA',
        consoleUrl: 'https://ollama.com',
        defaultApiKey: 'ollama',
        docs: { cn: 'https://docs.ollama.com/api/openai-compatibility', apiKey: 'https://docs.ollama.com/api/openai-compatibility', models: 'https://ollama.com/library' },
    },
    'openai-responses': {
        name: 'OpenAI Responses API（通用）',
        nameEn: 'OpenAI Responses API (compatible)',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-6.2-sol',
        envPrefix: 'OPENAI_RESPONSES',
        consoleUrl: 'https://platform.openai.com/api-keys',
        docs: { intl: 'https://platform.openai.com/docs/api-reference/responses/create', apiKey: 'https://platform.openai.com/api-keys', models: 'https://platform.openai.com/docs/models' },
    },
    xai: {
        name: 'xAI Grok',
        nameEn: 'xAI Grok',
        baseUrl: 'https://api.x.ai/v1',
        model: 'grok-4.7',
        envPrefix: 'XAI',
        consoleUrl: 'https://console.x.ai',
        docs: { intl: 'https://docs.x.ai/developers/quickstart', apiKey: 'https://docs.x.ai/developers/quickstart', models: 'https://docs.x.ai/developers/models' },
    },
    openrouter: {
        name: 'OpenRouter',
        nameEn: 'OpenRouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'openrouter/auto',
        envPrefix: 'OPENROUTER',
        consoleUrl: 'https://openrouter.ai',
        docs: { intl: 'https://openrouter.ai/docs/quickstart', apiKey: 'https://openrouter.ai/docs/api-reference/authentication', models: 'https://openrouter.ai/models' },
    },
    trustedrouter: {
        name: 'TrustedRouter',
        nameEn: 'TrustedRouter',
        baseUrl: 'https://api.trustedrouter.com/v1',
        model: 'trustedrouter/auto',
        envPrefix: 'TRUSTEDROUTER',
        consoleUrl: 'https://trustedrouter.com/console/api-keys?utm_source=wrong-notebook',
        docs: { intl: 'https://trustedrouter.com/docs?utm_source=wrong-notebook', apiKey: 'https://trustedrouter.com/console/api-keys?utm_source=wrong-notebook', models: 'https://trustedrouter.com/models?utm_source=wrong-notebook' },
    },
} as const satisfies Record<string, VendorPreset>;

export type VendorProviderId = keyof typeof VENDOR_PRESETS;

export const VENDOR_PROVIDER_IDS = Object.keys(VENDOR_PRESETS) as VendorProviderId[];

export interface VendorConfig {
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    /** 思考等级：按模型列表反馈的能力显示；空表示沿用服务端默认 */
    thinkingLevel?: ThinkingLevel;
}

/** 按界面语言取渠道的显示名称 */
export function getVendorName(provider: VendorProviderId, language: string): string {
    const preset = VENDOR_PRESETS[provider];
    return language === 'zh' ? preset.name : preset.nameEn;
}

export function isVendorProvider(provider: unknown): provider is VendorProviderId {
    return typeof provider === 'string' && Object.prototype.hasOwnProperty.call(VENDOR_PRESETS, provider);
}

/** 渠道是否使用内置占位 Key（本地服务等） */
export function hasDefaultApiKey(provider: VendorProviderId): boolean {
    return Boolean((VENDOR_PRESETS[provider] as VendorPreset).defaultApiKey);
}

/** 渠道配置补齐默认值后的结构；思考等级保持可选 */
export type ResolvedVendorConfig = Required<Omit<VendorConfig, 'thinkingLevel'>> & Pick<VendorConfig, 'thinkingLevel'>;

/** 未填写的地址和模型使用官方默认值 */
export function resolveVendorConfig(provider: VendorProviderId, config?: VendorConfig): ResolvedVendorConfig {
    const preset: VendorPreset = VENDOR_PRESETS[provider];
    return {
        apiKey: config?.apiKey || preset.defaultApiKey || '',
        baseUrl: config?.baseUrl || preset.baseUrl,
        model: config?.model || preset.model,
        thinkingLevel: config?.thinkingLevel,
    };
}
