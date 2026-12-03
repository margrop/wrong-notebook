import "server-only";

import { createLogger } from "@/lib/logger";

export const mcpLogger = createLogger("mcp:service");

/** 工具调用失败：消息直接返回给 MCP 客户端 */
export class McpToolError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "McpToolError";
    }
}

/** 从统一错误响应中提取可返回给 MCP 客户端的错误文本 */
export function describeResponseError(body: unknown): string | null {
    if (!body || typeof body !== "object" || !("error" in body)) return null;
    const error = body.error;
    if (!error || typeof error !== "object") return null;
    const code = "code" in error && typeof error.code === "string" ? error.code : null;
    const message = "message" in error && typeof error.message === "string" ? error.message : null;
    if (!code && !message) return null;
    return code ? `${code}: ${message ?? "request failed"}` : message;
}

/** 读取 NextResponse 的 JSON；非 2xx 时转换为工具错误 */
export async function readJsonResponse(response: { ok: boolean; status: number; json(): Promise<unknown> }): Promise<unknown> {
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
        throw new McpToolError(describeResponseError(body) ?? `Import task request failed (${response.status})`);
    }
    return body;
}

/** 把 consumeAiQuota 的拒绝响应转成工具错误；文本带上 code，供客户端识别（如 AI_QUOTA_INSUFFICIENT） */
export async function quotaRejectionError(rejection: Response): Promise<McpToolError> {
    const body = await rejection.clone().json().catch(() => null) as { code?: unknown; message?: unknown } | null;
    const code = typeof body?.code === 'string' ? body.code : 'AI_QUOTA_INSUFFICIENT';
    const message = typeof body?.message === 'string' ? body.message : 'AI quota is insufficient';
    return new McpToolError(`${code}: ${message}`);
}
