import "server-only";

/** 请求体超过路由上限时抛出，避免把超大 JSON 继续交给业务解析。 */
export class RequestBodyTooLargeError extends Error {
    constructor() {
        super('REQUEST_BODY_TOO_LARGE');
        this.name = 'RequestBodyTooLargeError';
    }
}

/**
 * 流式限长读取请求体为 Buffer：
 * - 先校验 Content-Length；
 * - 对 chunked 或无 Content-Length 的流逐块累计字节数，一旦超限立即 cancel 流并抛错，避免 OOM。
 */
export async function readRequestBodyBuffer(req: Request, maxBytes: number): Promise<Buffer> {
    const contentLengthHeader = req.headers.get('content-length');
    if (contentLengthHeader !== null && contentLengthHeader.trim() !== '') {
        const contentLength = Number(contentLengthHeader);
        if (Number.isFinite(contentLength) && contentLength > maxBytes) {
            throw new RequestBodyTooLargeError();
        }
    }

    if (req.body && typeof req.body.getReader === 'function') {
        const reader = req.body.getReader();
        const chunks: Uint8Array[] = [];
        let totalBytes = 0;
        try {
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (!value || value.byteLength === 0) continue;
                totalBytes += value.byteLength;
                if (totalBytes > maxBytes) {
                    await reader.cancel().catch(() => undefined);
                    throw new RequestBodyTooLargeError();
                }
                chunks.push(value);
            }
        } finally {
            reader.releaseLock();
        }
        return Buffer.concat(chunks, totalBytes);
    }

    const bytes = await req.arrayBuffer();
    if (bytes.byteLength > maxBytes) {
        throw new RequestBodyTooLargeError();
    }
    return Buffer.from(bytes);
}

/** 读取并解析 JSON，同时限制 Content-Length 与实际读取到的字节数。 */
export async function readJsonBody(req: Request, maxBytes: number): Promise<unknown> {
    const buffer = await readRequestBodyBuffer(req, maxBytes);
    try {
        return JSON.parse(buffer.toString('utf8')) as unknown;
    } catch {
        return null;
    }
}
