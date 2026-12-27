import OpenAI from "openai";
import type { ChatCompletion } from "openai/resources/chat/completions";
import type { AIService, AIConfig } from "./types";
import type { CompletionRequest } from './base-provider';
import type { CompletionResult } from './completion';
import { compactUsage, readRequestId } from './completion';
import { BaseAIProvider } from './base-provider';
import { createLogger } from '../logger';
import { getErrorMessage } from '../error-message';
import { isMaxTokensUnsupportedError } from './model-output-limits';
import { AI_OUTPUT_TRUNCATED, withModelOutputLimit } from './truncation';
import { isAIErrorCode, parseErrorCode } from './error-classification';
import { isEndpointDomain, normalizeThinkingLevel, openAICompatibleThinkingParams, parseEndpointHostname } from './thinking-level';
import type { ThinkingLevel } from './thinking-level';

const logger = createLogger('ai:openai');

/** OpenCode Go 网关要求的会话 ID：进程内保持稳定，便于网关路由与提示词缓存 */
const OPEN_CODE_SESSION_ID = globalThis.crypto.randomUUID();

export const DEFAULT_OPENAI_MODEL = 'gpt-6.2-sol';

/** 运行期遇到明确要求 max_completion_tokens 的模型，后续直接改用新参数名 */
const maxCompletionTokenModels = new Set<string>();

function prefersMaxCompletionTokens(model: string): boolean {
    const key = model.trim().toLowerCase();
    return maxCompletionTokenModels.has(key) || /(^|[/-])(o[1-9]|gpt-[5-9]|grok-4(?:\.|-|$))/i.test(key);
}

/** 发给 LongCat 的消息内容片段：OpenAI 格式的文字、图片，以及 LongCat 的 input_image */
type LongCatContentPart =
    | { type: 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
    | { type: 'input_image'; input_image: { data: string[]; type: 'url' } };

interface LongCatMessage {
    role: string;
    content: string | LongCatContentPart[];
}

type OpenAIUserContent = string | Array<
    { type: "text"; text: string } |
    { type: "image_url"; image_url: { url: string } }
>;

export class OpenAIProvider extends BaseAIProvider implements AIService {
    protected readonly providerName: string = 'OpenAI';
    protected openai: OpenAI;
    protected model: string;
    protected baseURL: string;
    protected apiKey: string;
    /** 思考等级；发送为 reasoning_effort */
    protected thinkingLevel?: ThinkingLevel;
    private isLongCat: boolean;
    private isOpenCode: boolean;
    private isTrustedRouter: boolean;

    constructor(config?: AIConfig, private readonly requestFetch?: typeof fetch) {
        super();
        const apiKey = config?.apiKey;
        const baseURL = config?.baseUrl;

        if (!apiKey) {
            throw new Error("AI_AUTH_ERROR: OPENAI_API_KEY is required for OpenAI provider");
        }

        this.model = config?.model || DEFAULT_OPENAI_MODEL;
        this.baseURL = baseURL || 'https://api.openai.com/v1';
        this.apiKey = apiKey;
        this.thinkingLevel = normalizeThinkingLevel(config?.thinkingLevel);
        this.isLongCat = this.baseURL.includes('longcat.chat');
        this.isOpenCode = isEndpointDomain(parseEndpointHostname(this.baseURL), 'opencode.ai');
        this.isTrustedRouter = isEndpointDomain(parseEndpointHostname(this.baseURL), 'trustedrouter.com');
        this.openai = this.createClient(config);

        logger.info({
            provider: 'OpenAI',
            model: this.model,
            baseURL: this.baseURL
        }, 'AI Provider initialized');
    }

    /** 创建 SDK 客户端；Azure 等子类可覆盖以使用其他 OpenAI 兼容客户端 */
    protected createClient(config: AIConfig): OpenAI {
        const defaultHeaders: Record<string, string> = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        };
        // OpenCode Go 网关缺少会话请求头会直接返回 400，必须随每次请求发送稳定的会话 ID
        if (this.isOpenCode) defaultHeaders['x-opencode-session'] = OPEN_CODE_SESSION_ID;
        // TrustedRouter 用 X-Title 标明请求来自哪个应用
        if (this.isTrustedRouter) defaultHeaders['X-Title'] = 'wrong-notebook';
        return new OpenAI({
            apiKey: this.apiKey,
            ...(this.requestFetch ? { fetch: this.requestFetch } : {}),
            baseURL: config?.baseUrl || undefined,
            defaultHeaders,
        });
    }

    /** 请求体中的 model 字段（Azure 使用 deployment 名称） */
    protected get requestModel(): string {
        return this.model;
    }

    protected get configuredModel(): string {
        return this.model;
    }

    /** withModelOutputLimit 使用的模型名（Azure 使用显示名而非 deployment） */
    protected get outputLimitModel(): string {
        return this.model;
    }

    private adaptMessagesForLongCat(messages: LongCatMessage[]): LongCatMessage[] {
        return messages.map(msg => {
            if (typeof msg.content === 'string') {
                return { ...msg, content: [{ type: 'text', text: msg.content }] };
            }
            if (Array.isArray(msg.content)) {
                const adapted = msg.content.map((part): LongCatContentPart => {
                    if (part.type === 'image_url') {
                        return {
                            type: 'input_image',
                            input_image: { data: [part.image_url.url], type: 'url' }
                        };
                    }
                    return part;
                });
                return { ...msg, content: adapted };
            }
            return msg;
        });
    }

    /**
     * 发送一次单轮对话，返回正文、token 用量与请求 ID。
     * 有图片且为 LongCat 时绕过 SDK 直接 fetch（LongCat 用 input_image 格式）；
     * 配图重绘（figure）时图片放在文字前，其余任务图片放在文字后。
     */
    protected async complete(request: CompletionRequest): Promise<CompletionResult> {
        const systemMessage = { role: "system", content: request.system };
        let userContent: OpenAIUserContent = request.user;

        const requestImages = request.images?.length ? request.images : request.image ? [request.image] : [];
        if (requestImages.length > 0) {
            const imageParts = requestImages.map((image) => ({
                type: "image_url" as const,
                image_url: {
                    url: image.base64.startsWith('data:')
                        ? image.base64
                        : `data:${image.mimeType || 'image/jpeg'};base64,${image.base64}`,
                },
            }));
            // 配图重绘：图片在文字前；其余任务（含多页分题）图片按顺序放在文字后
            userContent = request.task === 'figure'
                ? [...imageParts, { type: "text", text: request.user }]
                : [{ type: "text", text: request.user }, ...imageParts];
        }

        const thinkingParams = openAICompatibleThinkingParams(this.baseURL, this.outputLimitModel, this.thinkingLevel);
        const callWithOutputParam = async (maxTokens: number, run: (limitFields: { max_tokens?: number; max_completion_tokens?: number }) => Promise<ChatCompletion>) => {
            if (prefersMaxCompletionTokens(this.outputLimitModel)) {
                return run({ max_completion_tokens: maxTokens });
            }
            try {
                return await run({ max_tokens: maxTokens });
            } catch (error) {
                if (!isMaxTokensUnsupportedError(getErrorMessage(error))) throw error;
                maxCompletionTokenModels.add(this.outputLimitModel.trim().toLowerCase());
                return run({ max_completion_tokens: maxTokens });
            }
        };

        // LongCat 的多模态格式与 OpenAI 不同，analyze 和 question-split 任务绕过 SDK 直接请求
        const useLongCatFetch = requestImages.length > 0 && this.isLongCat &&
            (request.task === 'analyze' || request.task === 'question-split');

        if (useLongCatFetch) {
            const messages: LongCatMessage[] = [systemMessage, { role: "user", content: userContent }];
            const adaptedMessages = this.adaptMessagesForLongCat(messages);
            let longCatRequestId: string | undefined;
            const response = await withModelOutputLimit((maxTokens) => callWithOutputParam(maxTokens, async (limitFields) => {
                const res = await (this.requestFetch ?? fetch)(`${this.baseURL}/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${this.apiKey}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        model: this.model,
                        messages: adaptedMessages,
                        ...limitFields,
                        ...thinkingParams,
                    }),
                    signal: request.signal,
                });

                if (!res.ok) {
                    const errBody = await res.text();
                    logger.error({ status: res.status, body: errBody }, 'LongCat API error');
                    throw new Error(`${res.status} status code (${errBody})`);
                }

                longCatRequestId = readRequestId(res.headers);
                return await res.json() as ChatCompletion;
            }), this.outputLimitModel);

            const text = response.choices?.[0]?.message?.content || '';
            if (!text) throw new Error("Empty response from AI");
            return this.toCompletionResult(text, response, longCatRequestId);
        }

        let requestId: string | undefined;
        const response = await withModelOutputLimit((maxTokens) => callWithOutputParam(maxTokens, async (limitFields) => {
            const payload = {
                model: this.requestModel,
                messages: [
                    { role: "system" as const, content: request.system },
                    { role: "user" as const, content: userContent },
                ],
                ...limitFields,
                ...thinkingParams,
            };
            const { data, response: httpResponse } = await this.openai.chat.completions.create(
                payload as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
                { signal: request.signal },
            ).withResponse();
            requestId = readRequestId(httpResponse.headers);
            return data;
        }), this.outputLimitModel);

        // analyze/similar/reanswer 对空 choices 抛 AI_RESPONSE_ERROR，其余任务按空响应处理（AI_UNKNOWN_ERROR）
        if (request.task === 'analyze' || request.task === 'similar' || request.task === 'reanswer') {
            if (!response || !response.choices || response.choices.length === 0) {
                logger.error({ response: JSON.stringify(response) }, 'Invalid API response - no choices array');
                throw new Error("AI_RESPONSE_ERROR: API returned empty or invalid response");
            }
        }

        const text = response.choices?.[0]?.message?.content || "";
        if (!text) throw new Error("Empty response from AI");
        return this.toCompletionResult(text, response, requestId);
    }

    /** 流式补全：实时推送 delta 片段并在结束时汇总正文与 token 用量 */
    protected async completeStream(request: CompletionRequest, onDelta: (chunk: string) => void): Promise<CompletionResult> {
        const requestImages = request.images ?? (request.image ? [request.image] : []);
        const useLongCatFetch = requestImages.length > 0 && this.isLongCat &&
            (request.task === 'analyze' || request.task === 'question-split');
        if (useLongCatFetch) {
            const result = await this.complete(request);
            if (result.text) onDelta(result.text);
            return result;
        }

        let userContent: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> = request.user;
        if (requestImages.length > 0) {
            const imageParts = requestImages.map((img) => ({
                type: "image_url" as const,
                image_url: {
                    url: img.base64.startsWith('data:')
                        ? img.base64
                        : `data:${img.mimeType || 'image/jpeg'};base64,${img.base64}`,
                },
            }));
            userContent = request.task === 'figure'
                ? [...imageParts, { type: "text", text: request.user }]
                : [{ type: "text", text: request.user }, ...imageParts];
        }

        const thinkingParams = openAICompatibleThinkingParams(this.baseURL, this.outputLimitModel, this.thinkingLevel);
        let requestId: string | undefined;
        let model: string | undefined;
        let usage: OpenAI.Completions.CompletionUsage | undefined;
        let text = '';

        const openStream = async (maxTokens: number, includeUsage: boolean) => {
            const limitFields = prefersMaxCompletionTokens(this.outputLimitModel)
                ? { max_completion_tokens: maxTokens }
                : { max_tokens: maxTokens };
            const payload = {
                model: this.requestModel,
                messages: [
                    { role: "system" as const, content: request.system },
                    { role: "user" as const, content: userContent },
                ],
                ...limitFields,
                ...thinkingParams,
                stream: true as const,
                ...(includeUsage ? { stream_options: { include_usage: true } } : {}),
            };
            return this.openai.chat.completions.create(
                payload as OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming,
                { signal: request.signal },
            ).withResponse();
        };

        await withModelOutputLimit(async (maxTokens) => {
            let res;
            try {
                res = await openStream(maxTokens, true);
            } catch (error) {
                const msg = getErrorMessage(error);
                if (isMaxTokensUnsupportedError(msg)) {
                    maxCompletionTokenModels.add(this.outputLimitModel.trim().toLowerCase());
                    res = await openStream(maxTokens, true);
                } else if (/stream_options/i.test(msg)) {
                    res = await openStream(maxTokens, false);
                } else {
                    throw error;
                }
            }
            requestId = readRequestId(res.response.headers);
            let finishReason: string | null = null;
            for await (const chunk of res.data) {
                if (chunk.model) model = chunk.model;
                if (chunk.usage) usage = chunk.usage;
                const choice = chunk.choices?.[0];
                if (choice?.finish_reason) finishReason = choice.finish_reason;
                const delta = choice?.delta?.content;
                if (delta) {
                    text += delta;
                    onDelta(delta);
                }
            }
            return { choices: [{ finish_reason: finishReason }] };
        }, this.outputLimitModel);

        if (!text) {
            if (request.task === 'analyze' || request.task === 'similar' || request.task === 'reanswer') {
                throw new Error("AI_RESPONSE_ERROR: API returned empty or invalid response");
            }
            throw new Error("Empty response from AI");
        }

        return {
            text,
            usage: compactUsage(
                usage?.prompt_tokens,
                usage?.completion_tokens,
                usage?.prompt_tokens_details?.cached_tokens ?? (usage as { prompt_cache_hit_tokens?: number } | undefined)?.prompt_cache_hit_tokens,
            ),
            model: model || undefined,
            requestId,
        };
    }

    /** 从 Chat Completions 响应取 token 用量和实际模型 */
    private toCompletionResult(text: string, response: ChatCompletion, requestId: string | undefined): CompletionResult {
        return {
            text,
            usage: compactUsage(response.usage?.prompt_tokens, response.usage?.completion_tokens, response.usage?.prompt_tokens_details?.cached_tokens ?? (response.usage as { prompt_cache_hit_tokens?: number } | undefined)?.prompt_cache_hit_tokens),
            model: response.model || undefined,
            requestId,
        };
    }

    protected handleError(error: unknown): void {
        logger.error({ error }, 'OpenAI error');
        // 已经归类的错误码原样透传，避免再次归类时丢失（如 AI_AUTH_ERROR 被当成未知错误）
        if (error instanceof Error && (error.message === AI_OUTPUT_TRUNCATED || isAIErrorCode(error.message))) {
            throw error;
        }
        // 与各渠道共用同一套归类规则：网络中断、空正文、标签缺失等不再落到未知错误
        const code = parseErrorCode(error);
        throw new Error(code, { cause: error });
    }
}
