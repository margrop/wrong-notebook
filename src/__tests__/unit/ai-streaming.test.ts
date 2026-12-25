import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BaseAIProvider } from '@/lib/ai/base-provider';
import type { CompletionRequest } from '@/lib/ai/llm-client';
import type { CompletionEvent, CompletionResult } from '@/lib/ai/completion';
import { createSseResponse, wantsSseStream } from '@/lib/ai/sse';
import { OpenAIProvider } from '@/lib/ai/openai-provider';

class StreamingTestProvider extends BaseAIProvider {
    protected readonly providerName = 'test-streaming';
    protected readonly configuredModel = 'test-model';
    completeCalls = 0;
    streamCalls = 0;

    protected async complete(request: CompletionRequest): Promise<CompletionResult> {
        this.completeCalls += 1;
        return { text: `sync:${request.user}`, model: 'test-model', usage: { inputTokens: 10, outputTokens: 5 } };
    }

    protected async completeStream(request: CompletionRequest, onDelta: (chunk: string) => void): Promise<CompletionResult> {
        this.streamCalls += 1;
        if (request.signal?.aborted) {
            throw new Error('aborted');
        }
        onDelta('chunk-1 ');
        onDelta('chunk-2');
        return {
            text: 'chunk-1 chunk-2',
            model: 'test-model-stream',
            requestId: 'req-stream-1',
            usage: { inputTokens: 20, outputTokens: 12 },
        };
    }
}

class NonStreamingTestProvider extends BaseAIProvider {
    protected readonly providerName = 'test-non-streaming';
    protected readonly configuredModel = 'legacy-model';

    protected async complete(): Promise<CompletionResult> {
        return {
            text: 'fallback-full-text',
            model: 'legacy-model',
            usage: { inputTokens: 8, outputTokens: 4 },
        };
    }
}

describe('AI streaming transport & SSE (#380)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('BaseAIProvider 在提供 onDelta 时优先调用 completeStream 并记录 AiCompletion 用量', async () => {
        const provider = new StreamingTestProvider();
        const events: CompletionEvent[] = [];
        provider.observeCompletions((ev) => { events.push(ev); });

        const chunks: string[] = [];
        const text = await provider.run({
            task: 'reanswer',
            system: 'sys',
            user: 'hi',
            onDelta: (c) => chunks.push(c),
        });

        expect(text).toBe('chunk-1 chunk-2');
        expect(chunks).toEqual(['chunk-1 ', 'chunk-2']);
        expect(provider.streamCalls).toBe(1);
        expect(provider.completeCalls).toBe(0);
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
            task: 'reanswer',
            status: 'succeeded',
            model: 'test-model-stream',
            requestId: 'req-stream-1',
            usage: { inputTokens: 20, outputTokens: 12 },
        });
        expect(typeof events[0].durationMs).toBe('number');
    });

    it('未实现 completeStream 的 Provider 自动回退到 complete 并仍回调 onDelta 与记录用量', async () => {
        const provider = new NonStreamingTestProvider();
        const events: CompletionEvent[] = [];
        provider.observeCompletions((ev) => { events.push(ev); });

        const chunks: string[] = [];
        const text = await provider.run({
            task: 'reanswer',
            system: 'sys',
            user: 'hi',
            onDelta: (c) => chunks.push(c),
        });

        expect(text).toBe('fallback-full-text');
        expect(chunks).toEqual(['fallback-full-text']);
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
            status: 'succeeded',
            usage: { inputTokens: 8, outputTokens: 4 },
        });
    });

    it('客户端 signal 提前中止时抛出 AI_ABORTED 且通知失败事件', async () => {
        const provider = new StreamingTestProvider();
        const events: CompletionEvent[] = [];
        provider.observeCompletions((ev) => { events.push(ev); });

        const ac = new AbortController();
        ac.abort();

        await expect(provider.run({
            task: 'reanswer',
            system: 'sys',
            user: 'hi',
            signal: ac.signal,
            onDelta: () => {},
        })).rejects.toThrow('AI_ABORTED');
        expect(provider.streamCalls).toBe(0);
        expect(events).toHaveLength(1);
        expect(events[0].status).toBe('failed');
    });

    it('OpenAIProvider.completeStream 正确消费流式分片并汇总 usage 与 model', async () => {
        const provider = new OpenAIProvider({ apiKey: 'test-key', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' });
        const events: CompletionEvent[] = [];
        provider.observeCompletions((ev) => { events.push(ev); });

        async function* fakeStream() {
            yield { model: 'gpt-4o-mini-2024', choices: [{ delta: { content: 'Hello ' } }] };
            yield { model: 'gpt-4o-mini-2024', choices: [{ delta: { content: 'world' } }] };
            yield {
                model: 'gpt-4o-mini-2024',
                choices: [],
                usage: { prompt_tokens: 33, completion_tokens: 7 },
            };
        }

        const createMock = vi.fn().mockReturnValue({
            withResponse: vi.fn().mockResolvedValue({
                data: fakeStream(),
                response: new Response(null, { headers: { 'x-request-id': 'oa-req-99' } }),
            }),
        });
        (provider as unknown as { openai: { chat: { completions: { create: typeof createMock } } } }).openai = {
            chat: { completions: { create: createMock } },
        };

        const deltas: string[] = [];
        const text = await provider.run({
            task: 'reanswer',
            system: 'sys',
            user: 'question',
            onDelta: (c) => deltas.push(c),
        });

        expect(text).toBe('Hello world');
        expect(deltas).toEqual(['Hello ', 'world']);
        expect(createMock).toHaveBeenCalledTimes(1);
        expect(createMock.mock.calls[0][0]).toMatchObject({
            stream: true,
            stream_options: { include_usage: true },
        });
        expect(events[0]).toMatchObject({
            status: 'succeeded',
            model: 'gpt-4o-mini-2024',
            requestId: 'oa-req-99',
            usage: { inputTokens: 33, outputTokens: 7 },
        });
    });

    it('wantsSseStream 识别 Accept 头与 stream=1 查询参数', () => {
        expect(wantsSseStream(new Request('http://localhost/api/reanswer', { headers: { accept: 'text/event-stream' } }))).toBe(true);
        expect(wantsSseStream(new Request('http://localhost/api/reanswer?stream=1'))).toBe(true);
        expect(wantsSseStream(new Request('http://localhost/api/reanswer', { headers: { accept: 'application/json' } }))).toBe(false);
    });

    it('createSseResponse 输出标准 SSE 事件头并顺序推送 delta 与 result', async () => {
        const req = new Request('http://localhost/api/reanswer?stream=1');
        const res = createSseResponse(req, async (emit) => {
            emit.status('generating');
            emit.delta('答案：');
            emit.delta('42');
            emit.result({ answerText: '42', analysis: 'ok' });
        }, { heartbeatMs: 60_000 });

        expect(res.headers.get('content-type')).toContain('text/event-stream');
        expect(res.headers.get('x-accel-buffering')).toBe('no');

        const body = await res.text();
        expect(body).toContain('event: status\ndata: {"stage":"generating"}\n\n');
        expect(body).toContain('event: delta\ndata: {"text":"答案："}\n\n');
        expect(body).toContain('event: delta\ndata: {"text":"42"}\n\n');
        expect(body).toContain('event: result\ndata: {"answerText":"42","analysis":"ok"}\n\n');
    });
});
