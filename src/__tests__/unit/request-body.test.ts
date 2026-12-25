// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { readRequestBodyBuffer, readJsonBody, RequestBodyTooLargeError } from '@/lib/request-body';

describe('request-body streaming limit', () => {
    it('超过 maxBytes 的 chunked 流会在读取阶段立即 cancel，不继续拉取后续分片', async () => {
        const onCancel = vi.fn();
        let pulls = 0;
        const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
                pulls += 1;
                controller.enqueue(new Uint8Array(64).fill(65));
            },
            cancel() {
                onCancel();
            },
        });
        const req = new Request('http://localhost/api/import', {
            method: 'POST',
            body: stream,
            duplex: 'half',
        } as RequestInit);

        await expect(readRequestBodyBuffer(req, 100)).rejects.toThrow(RequestBodyTooLargeError);
        expect(onCancel).toHaveBeenCalledTimes(1);
        expect(pulls).toBeLessThanOrEqual(3);
    });

    it('Content-Length 超限时直接拒绝，不读取流', async () => {
        const req = new Request('http://localhost/api/import', {
            method: 'POST',
            headers: { 'content-length': '200' },
            body: 'small',
        });
        await expect(readRequestBodyBuffer(req, 100)).rejects.toThrow(RequestBodyTooLargeError);
    });

    it('正常流式读取并解析 JSON', async () => {
        const req = new Request('http://localhost/api/test', {
            method: 'POST',
            body: JSON.stringify({ ok: true, count: 3 }),
        });
        expect(await readJsonBody(req, 1024)).toEqual({ ok: true, count: 3 });
    });
});
