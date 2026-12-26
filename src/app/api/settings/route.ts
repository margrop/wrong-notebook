import { NextResponse } from "next/server";
import { withUser, withAdmin } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { z } from "zod";
import { getAppConfig, updateAppConfig } from "@/lib/config";
import { isValidConcurrencyLimit } from "@/lib/ai-concurrency-limit";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import type { AppConfig } from "@/lib/config";
import type { OpenAIInstance } from "@/types/api";
import { isValidTimeZone } from "@/lib/date-time";
import { VENDOR_PROVIDER_IDS } from "@/lib/ai/vendor-presets";
import { AI_PROVIDER_IDS } from "@/lib/ai/routing";
import { normalizeThinkingPolicy, THINKING_LEVELS, THINKING_STRATEGIES, THINKING_TASK_GROUPS } from "@/lib/ai/thinking-level";
import { CLOUD_TTS_PROVIDERS, TTS_MODES } from "@/lib/tts/constants";
import { isQuestionNumbering } from "@/lib/seq-no/seq-no-format";
import { TEACHING_RULES } from "@/lib/ai/teaching-rules/manifest";
import { normalizeHttpBaseUrl } from "@/lib/utils";
import { assertSafeExternalUrl } from "@/lib/outbound-url";

const logger = createLogger('api:settings');

const thinkingLevelSchema = z.enum(THINKING_LEVELS);

const minimaxCodeSchema = z.object({
    model: z.string().trim().max(100).optional(),
    autoCheckin: z.boolean().optional(),
    thinkingLevel: thinkingLevelSchema.optional(),
});

const openaiResponsesSchema = z.object({
    apiKey: z.string().trim().max(500).optional(),
    baseUrl: z.string().trim().max(500).pipe(z.union([z.literal(''), z.url({ protocol: /^https?$/ })])).optional(),
    model: z.string().trim().max(200).optional(),
    thinkingLevel: thinkingLevelSchema.optional(),
});

/** 渠道分工：空字符串表示跟随默认渠道，其余必须为内置渠道；各角色可单独覆盖模型 */
/** 按任务组配置思考强度：strategy 为预设或 custom，taskLevels 允许空字符串表示恢复默认 */
const thinkingPolicySchema = z.object({
    strategy: z.enum(THINKING_STRATEGIES).optional(),
    taskLevels: z.partialRecord(
        z.enum(THINKING_TASK_GROUPS),
        z.union([z.literal(''), thinkingLevelSchema]),
    ).optional(),
}).strict();

const routingSchema = z.object({
    vision: z.union([z.literal(''), z.enum(AI_PROVIDER_IDS)]).optional(),
    visionModel: z.string().trim().max(200).optional(),
    text: z.union([z.literal(''), z.enum(AI_PROVIDER_IDS)]).optional(),
    textModel: z.string().trim().max(200).optional(),
    fallback: z.union([z.literal(''), z.enum(AI_PROVIDER_IDS)]).optional(),
    fallbackModel: z.string().trim().max(200).optional(),
});

const cloudTtsSchema = z.object({
    model: z.string().trim().max(100).optional(),
    voice: z.string().trim().max(200).optional(),
    endpoint: z.union([z.literal(''), z.string().trim().max(500).pipe(z.url({ protocol: /^https?$/ }))]).optional(),
    apiKey: z.string().trim().max(500).optional(),
});

const ttsSchema = z.object({
    mode: z.enum(TTS_MODES).optional(),
    ...Object.fromEntries(CLOUD_TTS_PROVIDERS.map((id) => [id, cloudTtsSchema.optional()])),
});

/** AI 超时按毫秒保存；0 表示留空回退默认值，上限与设置界面的 600 秒一致 */
const timeoutsSchema = z.object({
    analyze: z.number().int().min(0).max(600_000).optional(),
}).strict();

/** 题型讲解规则覆盖：按语言保存文本，留空使用源码默认规则；只接受内置规则 id 与两种语言 */
const teachingRuleOverrideSchema = z.object({
    zh: z.string().max(20_000).optional(),
    en: z.string().max(20_000).optional(),
}).strict();

const promptsSchema = z.object({
    analyze: z.string().max(20_000).optional(),
    similar: z.string().max(20_000).optional(),
    reanswer: z.string().max(20_000).optional(),
    teachingRules: z.record(z.string().min(1).max(100), teachingRuleOverrideSchema).optional().refine(
        (rules) => rules === undefined || Object.keys(rules).every((id) => TEACHING_RULES.some((rule) => rule.id === id)),
        { message: 'Unknown teaching rule id' },
    ),
}).strict();

/** 通用设置允许写入的顶层字段；未知字段一律丢弃，避免任意键写进 app-config.json */
const SETTINGS_FIELDS = new Set<string>([
    'aiProvider',
    'allowRegistration',
    'aiDailyLimit',
    'aiConcurrencyLimit',
    'timeZone',
    'questionNumbering',
    'figureReview',
    'collapseAnswersForStudents',
    'studentFocusMode',
    'setupCompletedAt',
    'openai',
    'gemini',
    'azure',
    'anthropic',
    'minimaxCode',
    'minimaxCodeGlobal',
    'routing',
    'thinking',
    'prompts',
    'timeouts',
    'tts',
    ...VENDOR_PROVIDER_IDS,
]);

export const dynamic = 'force-dynamic';

/**
 * GET /api/settings
 * 管理员拿到完整配置（含 API Key）；普通用户只返回非敏感字段
 */
export const GET = withUser(async (_req: Request, { session }: AuthenticatedContext) => {
    // 协议与遥测设置由专用接口读写，不随通用设置返回，避免保存时用旧值覆盖
    const { eula, telemetry, ...config } = getAppConfig();
    if (session.user.role !== 'admin') {
        return NextResponse.json({
            aiProvider: config.aiProvider,
            timeouts: config.timeouts,
            timeZone: config.timeZone,
            questionNumbering: config.questionNumbering,
            collapseAnswersForStudents: config.collapseAnswersForStudents !== false,
            studentFocusMode: config.studentFocusMode === true,
        });
    }
    return NextResponse.json(config);
});

async function handlePost(req: Request) {
    try {
        const rawBody: unknown = await req.json().catch(() => null);
        if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
            return badRequest('INVALID_SETTINGS_PAYLOAD');
        }
        const body = rawBody as Partial<AppConfig> & Record<string, unknown>;
        // 协议同意状态与遥测开关只能经专用接口修改（需同意协议才能开启外发）
        delete body.eula;
        delete body.telemetry;
        for (const key of Object.keys(body)) {
            if (!SETTINGS_FIELDS.has(key)) delete body[key];
        }
        if (body.aiProvider !== undefined && !AI_PROVIDER_IDS.includes(body.aiProvider)) {
            return badRequest('INVALID_AI_PROVIDER');
        }
        if (body.timeouts !== undefined) {
            const parsed = timeoutsSchema.safeParse(body.timeouts);
            if (!parsed.success) return badRequest('INVALID_TIMEOUTS');
            body.timeouts = parsed.data;
        }
        if (body.timeZone !== undefined) {
            if (!isValidTimeZone(body.timeZone)) return badRequest('INVALID_TIME_ZONE');
            body.timeZone = body.timeZone.trim();
        }
        if (body.questionNumbering !== undefined && !isQuestionNumbering(body.questionNumbering)) {
            return badRequest('INVALID_QUESTION_NUMBERING');
        }
        if (body.figureReview !== undefined && typeof body.figureReview !== 'boolean') {
            return badRequest('INVALID_FIGURE_REVIEW');
        }
        if (body.studentFocusMode !== undefined && typeof body.studentFocusMode !== 'boolean') {
            return badRequest('Invalid studentFocusMode');
        }
        if (body.collapseAnswersForStudents !== undefined && typeof body.collapseAnswersForStudents !== 'boolean') {
            return badRequest('INVALID_COLLAPSE_ANSWERS_FOR_STUDENTS');
        }
        if (body.aiDailyLimit !== undefined && !(Number.isInteger(body.aiDailyLimit) && body.aiDailyLimit >= 0)) {
            return badRequest('INVALID_AI_DAILY_LIMIT');
        }
        if (body.aiConcurrencyLimit !== undefined && !isValidConcurrencyLimit(body.aiConcurrencyLimit)) {
            return badRequest('INVALID_AI_CONCURRENCY_LIMIT');
        }
        if (body.thinking !== undefined) {
            const parsed = thinkingPolicySchema.safeParse(body.thinking);
            if (!parsed.success) return badRequest('INVALID_AI_THINKING_POLICY');
            body.thinking = normalizeThinkingPolicy(parsed.data);
        }
        if (body.routing !== undefined) {
            const parsed = routingSchema.safeParse(body.routing);
            if (!parsed.success) return badRequest('INVALID_AI_ROUTING');
            body.routing = parsed.data;
        }
        if (body.minimaxCode !== undefined) {
            const parsed = minimaxCodeSchema.safeParse(body.minimaxCode);
            if (!parsed.success) return badRequest('INVALID_MINIMAX_CODE_CONFIG');
            // 只保存模型和自动签到开关；登录凭据与签到记录由服务端单独管理
            body.minimaxCode = parsed.data;
        }
        if (body.minimaxCodeGlobal !== undefined) {
            const parsed = minimaxCodeSchema.safeParse(body.minimaxCodeGlobal);
            if (!parsed.success) return badRequest('INVALID_MINIMAX_CODE_CONFIG');
            body.minimaxCodeGlobal = parsed.data;
        }
        if (body['openai-responses'] !== undefined) {
            const parsed = openaiResponsesSchema.safeParse(body['openai-responses']);
            if (!parsed.success) return badRequest('INVALID_OPENAI_RESPONSES_CONFIG');
            body['openai-responses'] = parsed.data;
        }
        if (body.tts !== undefined) {
            const parsed = ttsSchema.safeParse(body.tts);
            if (!parsed.success) return badRequest('INVALID_TTS_CONFIG');
            body.tts = parsed.data;
        }
        if (body.prompts !== undefined) {
            const parsed = promptsSchema.safeParse(body.prompts);
            if (!parsed.success) return badRequest('INVALID_PROMPTS');
            body.prompts = parsed.data;
        }
        // 思考等级只接受预定义档位；各渠道配置与 OpenAI 实例逐项校验
        const channels = ['gemini', 'azure', 'anthropic', ...VENDOR_PROVIDER_IDS];
        for (const id of channels) {
            const channel = body[id] as { thinkingLevel?: unknown } | undefined;
            const level = channel?.thinkingLevel;
            if (level !== undefined && !thinkingLevelSchema.safeParse(level).success) {
                return badRequest('INVALID_AI_THINKING_LEVEL');
            }
        }
        if (body.openai?.instances?.some((instance: OpenAIInstance) =>
            instance.thinkingLevel !== undefined && !thinkingLevelSchema.safeParse(instance.thinkingLevel).success
        )) {
            return badRequest('INVALID_AI_THINKING_LEVEL');
        }
        // 统一校验所有 AI 渠道与云端语音出站地址，拦截云元数据等不安全目标
        const outboundUrls: string[] = [];
        if (typeof body.gemini?.baseUrl === 'string' && body.gemini.baseUrl.trim()) {
            outboundUrls.push(body.gemini.baseUrl.trim());
        }
        if (typeof body.anthropic?.baseUrl === 'string' && body.anthropic.baseUrl.trim()) {
            outboundUrls.push(body.anthropic.baseUrl.trim());
        }
        if (typeof body.azure?.endpoint === 'string' && body.azure.endpoint.trim()) {
            outboundUrls.push(body.azure.endpoint.trim());
        }
        if (typeof body['openai-responses']?.baseUrl === 'string' && body['openai-responses'].baseUrl.trim()) {
            outboundUrls.push(body['openai-responses'].baseUrl.trim());
        }
        if (Array.isArray(body.openai?.instances)) {
            for (const instance of body.openai.instances as OpenAIInstance[]) {
                if (typeof instance.baseUrl === 'string' && instance.baseUrl.trim()) {
                    outboundUrls.push(instance.baseUrl.trim());
                }
            }
        }
        for (const id of VENDOR_PROVIDER_IDS) {
            const vendor = body[id] as { baseUrl?: unknown } | undefined;
            if (typeof vendor?.baseUrl === 'string' && vendor.baseUrl.trim()) {
                outboundUrls.push(vendor.baseUrl.trim());
            }
        }
        if (body.tts) {
            for (const id of CLOUD_TTS_PROVIDERS) {
                const endpoint = body.tts[id]?.endpoint;
                if (typeof endpoint === 'string' && endpoint.trim()) {
                    outboundUrls.push(endpoint.trim());
                }
            }
        }
        for (const rawUrl of outboundUrls) {
            try {
                const normalizedUrl = normalizeHttpBaseUrl(rawUrl);
                await assertSafeExternalUrl(normalizedUrl, { allowPrivateAddresses: true });
            } catch {
                return badRequest('UNSAFE_OUTBOUND_URL');
            }
        }

        const currentConfig = getAppConfig();

        // Don't save masked keys if they somehow get sent back (for Gemini)
        if (body.gemini?.apiKey === '********') {
            // 保留原有的 API Key
            body.gemini.apiKey = currentConfig.gemini?.apiKey;
        }

        // For OpenAI instances, preserve original keys for masked entries
        if (body.openai?.instances) {
            const currentInstances = currentConfig.openai?.instances || [];
            body.openai.instances = body.openai.instances.map((instance: OpenAIInstance) => {
                if (instance.apiKey === '********') {
                    // 查找原有实例并保留其 API Key
                    const originalInstance = currentInstances.find((i: OpenAIInstance) => i.id === instance.id);
                    return {
                        ...instance,
                        apiKey: originalInstance?.apiKey || '',
                    };
                }
                return instance;
            });
        }

        // For Azure, preserve original key if masked
        if (body.azure?.apiKey === '********') {
            body.azure.apiKey = currentConfig.azure?.apiKey;
        }

        if (body.anthropic?.apiKey === '********') {
            body.anthropic.apiKey = currentConfig.anthropic?.apiKey;
        }

        for (const id of VENDOR_PROVIDER_IDS) {
            if (body[id]?.apiKey === '********') {
                body[id].apiKey = currentConfig[id]?.apiKey;
            }
        }
        for (const id of CLOUD_TTS_PROVIDERS) {
            if (body.tts?.[id]?.apiKey === '********') {
                body.tts[id].apiKey = currentConfig.tts?.[id]?.apiKey;
            }
        }

        const { eula, telemetry, ...updatedConfig } = updateAppConfig(body);
        return NextResponse.json(updatedConfig);
    } catch (error) {
        logger.error({ error }, 'Failed to update settings');
        return internalError("Failed to update settings");
    }
}

export const POST = withAdmin(handlePost);
