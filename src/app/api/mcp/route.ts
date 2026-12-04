import { createLogger } from "@/lib/logger";
import { getClientIp, mcpAuthFailureIpLimiter, mcpIpLimiter } from "@/lib/rate-limit";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateMcpRequest } from "@/lib/mcp/auth";
import { createMcpServer } from "@/lib/mcp/server";

const logger = createLogger("api:mcp");

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** MCP 请求体上限：容纳含 base64 原图的 add_question 调用 */
const MAX_REQUEST_BODY_SIZE = 24 * 1024 * 1024;

/** JSON-RPC 错误响应（HTTP 层鉴权、限流或配置错误）；限流时附带 Retry-After 秒数 */
function mcpHttpError(status: number, code: number, message: string, retryAfterMs?: number): Response {
    const headers = new Headers({
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
    });
    if (retryAfterMs !== undefined) {
        headers.set("Retry-After", String(Math.max(1, Math.ceil(retryAfterMs / 1000))));
    }
    return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: null,
        error: { code, message },
    }), {
        status,
        headers,
    });
}

/**
 * 部分 MCP 客户端只发送 application/json；SDK 的 Streamable HTTP 校验要求
 * Accept 同时列出 application/json 与 text/event-stream，这里补齐缺失值。
 */
function normalizeMcpAccept(req: Request): Request {
    const accept = req.headers.get("accept");
    if (accept?.includes("application/json") && accept.includes("text/event-stream")) {
        return req;
    }
    const headers = new Headers(req.headers);
    headers.set("Accept", "application/json, text/event-stream");
    return new Request(req, { headers });
}

/**
 * MCP Streamable HTTP 端点（无状态）。
 * 认证：Authorization: Bearer <MCP_API_KEY> 或 x-api-key；默认目标账号由 MCP_USER_EMAIL 固定，
 * 工具可传 account 指定 MCP_ALLOWED_EMAILS 白名单内的账号。
 * 每个请求创建独立传输与服务实例，不依赖 Mcp-Session-Id；POST 返回 JSON 响应。
 */
export async function POST(req: Request) {
    // 按客户端 IP 限流：取不到 IP（未经代理的直接连接）时跳过，避免所有调用方共用计数
    const clientIp = getClientIp(req.headers);
    if (clientIp) {
        const requestRetryAfter = mcpIpLimiter.retryAfter(clientIp);
        if (requestRetryAfter > 0) {
            return mcpHttpError(429, -32000, "Too many MCP requests; retry after the indicated delay", requestRetryAfter);
        }
        mcpIpLimiter.hit(clientIp);
        const authRetryAfter = mcpAuthFailureIpLimiter.retryAfter(clientIp);
        if (authRetryAfter > 0) {
            return mcpHttpError(429, -32001, "Too many failed MCP authentication attempts; retry after the indicated delay", authRetryAfter);
        }
    }

    const auth = await authenticateMcpRequest(req);
    if (!auth.ok) {
        // 只把 401 计为鉴权失败；未配置服务（503）不是调用方的错误
        if (clientIp && auth.status === 401) mcpAuthFailureIpLimiter.hit(clientIp);
        return mcpHttpError(auth.status, -32001, auth.message);
    }
    // 鉴权成功后清零该 IP 的失败计数，偶发错误密钥不会累积到锁定
    if (clientIp) mcpAuthFailureIpLimiter.reset(clientIp);

    const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
        maxRequestBodySize: MAX_REQUEST_BODY_SIZE,
    });
    const server = createMcpServer(auth.user, auth.allowedEmails);

    try {
        await server.connect(transport);
        return await transport.handleRequest(normalizeMcpAccept(req));
    } catch (error) {
        logger.error({ error }, "MCP request failed");
        return mcpHttpError(500, -32603, "MCP request failed");
    } finally {
        await server.close();
    }
}

/** 无状态端点不提供 GET SSE 流；客户端应使用 POST */
export async function GET() {
    const response = mcpHttpError(405, -32000, "MCP Streamable HTTP: use POST; this server has no standalone SSE stream");
    response.headers.set("Allow", "POST");
    return response;
}

/** 无状态端点没有可终止的会话 */
export async function DELETE() {
    const response = mcpHttpError(405, -32000, "MCP Streamable HTTP: no session to delete");
    response.headers.set("Allow", "POST");
    return response;
}
