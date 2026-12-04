import "server-only";

/** 响应体超过字节上限时抛出；调用方按业务错误返回 */
export class ResponseTooLargeError extends Error {
    constructor(maxBytes: number) {
        super(`RESPONSE_TOO_LARGE: response body exceeds ${maxBytes} bytes`);
        this.name = "ResponseTooLargeError";
    }
}

function declaredLength(response: Response): number {
    const value = Number(response.headers.get("content-length"));
    return Number.isFinite(value) && value > 0 ? value : 0;
}

/** 流式读取响应体，超过 maxBytes 时中止读取；无 body 的模拟响应按 arrayBuffer 读取 */
export async function readResponseBufferLimited(response: Response, maxBytes: number): Promise<Buffer> {
    const declared = declaredLength(response);
    if (declared > maxBytes) throw new ResponseTooLargeError(maxBytes);
    if (!response.body) return Buffer.from(await response.arrayBuffer());

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            throw new ResponseTooLargeError(maxBytes);
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), total);
}

/** 流式读取文本响应并限制字节数；无 body 的模拟响应退回 text() */
export async function readResponseTextLimited(response: Response, maxBytes: number): Promise<string> {
    if (!response.body) return await response.text();
    return (await readResponseBufferLimited(response, maxBytes)).toString("utf8");
}

/** 读取 JSON 响应并限制字节数；无 body 的模拟响应退回 json() */
export async function readJsonResponse(response: Response, maxBytes: number): Promise<unknown> {
    if (!response.body) return await response.json();
    const text = await readResponseTextLimited(response, maxBytes);
    return text ? JSON.parse(text) : null;
}
