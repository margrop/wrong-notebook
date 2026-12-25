import "server-only";

export interface SseEmitter {
    /** 推送增量文本片段 */
    delta: (text: string) => void;
    /** 推送阶段状态提示 */
    status: (stage: string) => void;
    /** 推送最终结构化结果 */
    result: (data: unknown) => void;
    /** 推送结构化错误消息 */
    error: (message: string) => void;
}

const DEFAULT_HEARTBEAT_MS = 15_000;

/** 判断客户端是否请求 SSE 流式响应（Accept: text/event-stream 或 ?stream=1） */
export function wantsSseStream(req: Request): boolean {
    const accept = req.headers.get('accept') ?? '';
    if (accept.includes('text/event-stream')) return true;
    try {
        return new URL(req.url).searchParams.get('stream') === '1';
    } catch {
        return false;
    }
}

function formatSseEvent(event: string, data: unknown): string {
    return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * 构造标准 SSE Response：
 * - 设置 X-Accel-Buffering: no 防止 Nginx/Cloudflare 缓冲导致首字节延迟或 504；
 * - 定期发送 SSE 注释心跳保持反向代理连接活跃；
 * - 监听客户端断开（req.signal）并安全收口。
 */
export function createSseResponse(
    req: Request,
    run: (emit: SseEmitter) => Promise<void>,
    options?: { heartbeatMs?: number },
): Response {
    const encoder = new TextEncoder();
    const heartbeatMs = options?.heartbeatMs ?? DEFAULT_HEARTBEAT_MS;

    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            let closed = false;
            const safeEnqueue = (chunk: string) => {
                if (closed || req.signal.aborted) return;
                try {
                    controller.enqueue(encoder.encode(chunk));
                } catch {
                    closed = true;
                }
            };
            const safeClose = () => {
                if (closed) return;
                closed = true;
                clearInterval(heartbeat);
                req.signal.removeEventListener('abort', onAbort);
                try {
                    controller.close();
                } catch {
                    // 流已被客户端关闭
                }
            };
            const onAbort = () => safeClose();
            req.signal.addEventListener('abort', onAbort, { once: true });

            const heartbeat = setInterval(() => {
                safeEnqueue(': ping\n\n');
            }, heartbeatMs);

            const emit: SseEmitter = {
                delta: (text) => {
                    if (text) safeEnqueue(formatSseEvent('delta', { text }));
                },
                status: (stage) => {
                    safeEnqueue(formatSseEvent('status', { stage }));
                },
                result: (data) => {
                    safeEnqueue(formatSseEvent('result', data));
                },
                error: (message) => {
                    safeEnqueue(formatSseEvent('error', { error: message }));
                },
            };

            Promise.resolve()
                .then(() => run(emit))
                .catch((error: unknown) => {
                    if (!req.signal.aborted) {
                        const message = error instanceof Error ? error.message : String(error);
                        emit.error(message || 'Stream error');
                    }
                })
                .finally(() => {
                    safeClose();
                });
        },
    });

    return new Response(stream, {
        status: 200,
        headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no',
        },
    });
}
