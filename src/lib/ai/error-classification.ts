/**
 * AI 错误消息 → 标准化错误代码的单一归类逻辑。
 * 前端负责翻译错误码显示给用户。
 *
 * 规则来源：优先读取 SDK 异常对象的结构化 status/statusCode/code，
 * 缺失时再使用带词边界的状态码与关键词匹配兜底，避免请求 ID 中的数字误触发熔断。
 */

/** 模型不支持图片输入：所有带图调用共用的标准错误码 */
export const AI_IMAGE_NOT_SUPPORTED = 'AI_IMAGE_NOT_SUPPORTED' as const;

const AI_ERROR_CODES = [
    'AI_CONNECTION_FAILED', 'AI_TIMEOUT_ERROR', 'AI_QUOTA_EXCEEDED',
    'AI_PERMISSION_DENIED', 'AI_NOT_FOUND', 'AI_RESPONSE_ERROR',
    'AI_AUTH_ERROR', 'AI_SERVICE_UNAVAILABLE', 'AI_UNKNOWN_ERROR',
    'AI_OUTPUT_TRUNCATED', AI_IMAGE_NOT_SUPPORTED
] as const;

export type AIErrorCode = typeof AI_ERROR_CODES[number];

const NETWORK_ERROR_CODES = new Set([
    'ECONNREFUSED',
    'ENOTFOUND',
    'ETIMEDOUT',
    'ECONNRESET',
    'EPIPE',
    'EAI_AGAIN',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_SOCKET',
    'UND_ERR_HEADERS_TIMEOUT',
    'UND_ERR_BODY_TIMEOUT',
]);

/**
 * 判断错误消息中是否已包含标准 AI 错误码（AI Provider 已归类过）。
 */
export function isAIErrorCode(msg: string): boolean {
    return AI_ERROR_CODES.some(code => msg.includes(code));
}

/** 供应商因模型不支持图片输入而拒绝请求 */
export function isImageUnsupportedError(error: unknown): boolean {
    const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
    return /(image|vision|multimodal|multi-modal|图片|图像|视觉|多模态)/.test(message)
        && /(not support|unsupported|does not accept|cannot|invalid content type|not allowed|不支持|无法处理)/.test(message);
}

function readNumericStatus(obj: Record<string, unknown>): number | undefined {
    const direct = obj.status ?? obj.statusCode;
    if (typeof direct === 'number' && Number.isInteger(direct)) return direct;
    if (typeof obj.response === 'object' && obj.response !== null) {
        const resStatus = (obj.response as Record<string, unknown>).status;
        if (typeof resStatus === 'number' && Number.isInteger(resStatus)) return resStatus;
    }
    return undefined;
}

function readErrorCodeField(obj: Record<string, unknown>): string | undefined {
    if (typeof obj.code === 'string' && obj.code.trim()) return obj.code.trim();
    return undefined;
}

function classifyStructuredError(error: unknown): AIErrorCode | null {
    if (typeof error !== 'object' || error === null) return null;
    const record = error as Record<string, unknown>;
    const causeRecord = typeof record.cause === 'object' && record.cause !== null
        ? (record.cause as Record<string, unknown>)
        : null;

    const name = typeof record.name === 'string' ? record.name : '';
    if (name === 'AbortError' || name === 'TimeoutError') {
        return 'AI_TIMEOUT_ERROR';
    }

    const status = readNumericStatus(record) ?? (causeRecord ? readNumericStatus(causeRecord) : undefined);
    if (status !== undefined) {
        if (status === 401) return 'AI_AUTH_ERROR';
        if (status === 403) return 'AI_PERMISSION_DENIED';
        if (status === 404) return 'AI_NOT_FOUND';
        if (status === 402 || status === 429) return 'AI_QUOTA_EXCEEDED';
        if (status === 408) return 'AI_TIMEOUT_ERROR';
        if (status >= 500 && status <= 599) return 'AI_SERVICE_UNAVAILABLE';
    }

    const code = (readErrorCodeField(record) ?? (causeRecord ? readErrorCodeField(causeRecord) : undefined))?.toUpperCase();
    if (code) {
        if (NETWORK_ERROR_CODES.has(code)) return 'AI_CONNECTION_FAILED';
        if (code === 'INSUFFICIENT_QUOTA' || code === 'RATE_LIMIT_EXCEEDED') return 'AI_QUOTA_EXCEEDED';
        if (code === 'INVALID_API_KEY' || code === 'AUTHENTICATION_ERROR') return 'AI_AUTH_ERROR';
        if (code === 'MODEL_NOT_FOUND') return 'AI_NOT_FOUND';
    }

    return null;
}

/**
 * 解析错误并返回标准化错误代码。
 * 1. 若错误消息中已包含标准 AI 错误码（AI Provider 抛出），直接传递。
 * 2. 模型不支持图片输入优先识别，确保带图调用可触发备用渠道降级。
 * 3. 优先读取 SDK 异常对象的结构化 status/statusCode/code。
 * 4. 回退使用带词边界的状态码与关键词匹配。
 */
export function parseErrorCode(error: unknown): string {
    const msg = error instanceof Error ? error.message : String(error);
    const msgLower = msg.toLowerCase();

    // 1. 首先检查是否是 AI Provider 抛出的标准错误代码（直接传递）
    for (const code of AI_ERROR_CODES) {
        if (msg.includes(code)) {
            return code;
        }
    }

    // 2. 模型不支持图片输入：优先于状态码与网络关键词，确保带图调用可触发备用渠道降级
    if (isImageUnsupportedError(error)) return AI_IMAGE_NOT_SUPPORTED;

    // 3. 优先读取结构化状态码/错误码
    const structured = classifyStructuredError(error);
    if (structured) return structured;

    // 4. 原始错误消息回退解析（状态码使用词边界，防止 req_500123 等误匹配）
    // 认证错误
    if (/\b401\b/.test(msgLower) || msgLower.includes('unauthorized') || msgLower.includes('api key')) {
        return 'AI_AUTH_ERROR';
    }
    // 权限错误
    if (/\b403\b/.test(msgLower) || msgLower.includes('forbidden') || msgLower.includes('permission')) {
        return 'AI_PERMISSION_DENIED';
    }
    // 资源不存在 / 模型不存在 / 404
    if (/\b404\b/.test(msgLower) || msgLower.includes('not found') || msgLower.includes('does not exist')) {
        return 'AI_NOT_FOUND';
    }
    // 频率限制 / 配额 / 余额不足：免费积分或充值余额用完时服务商多返回 402 或余额相关文案
    if (/\b(?:429|402)\b/.test(msgLower) || msgLower.includes('rate limit') || msgLower.includes('too many') ||
        msgLower.includes('quota') || msgLower.includes('额度') || msgLower.includes('insufficient') ||
        msgLower.includes('balance') || msgLower.includes('余额') || msgLower.includes('积分') || msgLower.includes('credit')) {
        return 'AI_QUOTA_EXCEEDED';
    }
    // 网络/连接错误：undici 在 HTTP/2 连接中断时抛 TypeError「terminated」，另有 socket hang up 等
    if (msgLower.includes('fetch failed') || msgLower.includes('network') || msgLower.includes('connect') ||
        msgLower.includes('enotfound') || msgLower.includes('econnrefused') || msgLower.includes('etimedout') ||
        msgLower.includes('econnreset') || msgLower.includes('terminated') || msgLower.includes('socket hang up') ||
        msgLower.includes('other side closed') || msgLower.includes('epipe')) {
        return 'AI_CONNECTION_FAILED';
    }
    // 超时 (包括 408)
    if (msgLower.includes('timeout') || msgLower.includes('timed out') || msgLower.includes('aborted') || /\b408\b/.test(msgLower)) {
        return 'AI_TIMEOUT_ERROR';
    }
    // 服务器错误
    if (/\b50[0234]\b/.test(msgLower) ||
        msgLower.includes('无可用') || msgLower.includes('overloaded') || msgLower.includes('unavailable')) {
        return 'AI_SERVICE_UNAVAILABLE';
    }
    // AI 响应格式错误：标签缺失、空正文与 JSON 解析失败都按返回异常处理
    if (msgLower.includes('invalid json') || msgLower.includes('parse') || msgLower.includes('json') ||
        msgLower.includes('missing critical xml') || msgLower.includes('invalid ai response') ||
        msgLower.includes('empty response')) {
        return 'AI_RESPONSE_ERROR';
    }

    // 兜底：返回未知错误
    return 'AI_UNKNOWN_ERROR';
}
