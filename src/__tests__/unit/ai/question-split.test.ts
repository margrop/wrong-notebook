/**
 * AI 分题：四个主要提供商都把真实图片随请求发送，并输出同一种统一结构；模型输出按不可信数据校验
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    openaiCreate: vi.fn(),
    azureCreate: vi.fn(),
    geminiGenerate: vi.fn(),
    anthropicCreate: vi.fn(),
}));

vi.mock('openai', async () => {
    const { sdkMethod } = await import('../../helpers/sdk-response');
    return {
        default: class MockOpenAI {
            chat = { completions: { create: sdkMethod(mocks.openaiCreate) } };
        },
        AzureOpenAI: class MockAzureOpenAI {
            chat = { completions: { create: sdkMethod(mocks.azureCreate) } };
        },
    };
});
vi.mock('@google/genai', () => ({
    GoogleGenAI: class MockGoogleGenAI {
        models = { generateContent: mocks.geminiGenerate };
    },
}));
vi.mock('@anthropic-ai/sdk', async () => {
    const { sdkMethod } = await import('../../helpers/sdk-response');
    class APIError extends Error {}
    class MockAnthropic {
        static APIError = APIError;
        static APIConnectionError = APIError;
        static APIConnectionTimeoutError = APIError;
        messages = { create: sdkMethod(mocks.anthropicCreate) };
    }
    return { default: MockAnthropic };
});
vi.mock('@/lib/logger', () => ({
    createLogger: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), box: vi.fn(), divider: vi.fn() })),
}));
vi.mock('@/lib/config', () => ({ getAppConfig: vi.fn(() => ({ prompts: {} })) }));

import { AnthropicProvider } from '@/lib/ai/anthropic-provider';
import { AzureOpenAIProvider } from '@/lib/ai/azure-provider';
import { GeminiProvider } from '@/lib/ai/gemini-provider';
import { OpenAIProvider } from '@/lib/ai/openai-provider';
import { normalizeSplitRegion, parseQuestionSplit } from '@/lib/ai/question-split';
import type { QuestionSplitInput } from '@/lib/ai/question-split';
import { QUESTION_SPLIT_CONTRACT_TITLE } from '@/lib/ai/prompts';
import type { AIService } from '@/lib/ai/types';

const IMAGE_BASE64 = '/9j/4AAQSkZJRgABAQ';
const imageInput: QuestionSplitInput = { kind: 'image', imageBase64: IMAGE_BASE64, mimeType: 'image/jpeg', language: 'zh' };
const textInput: QuestionSplitInput = { kind: 'text', lines: ['标题', '1．计算 1 + 1。', '2．如图，求面积。', '（1）求长；', '（2）求宽。'], language: 'zh' };
const IMAGE_REPLY = JSON.stringify({
    quality: 'clear',
    questions: [
        { label: '1．', text: '如图，求长方形的面积。', regions: [{ x: 50, y: 40, w: 900, h: 300 }], hasFigure: true, unclear: false },
        { label: 2, text: '下列说法正确的是', regions: [{ x: 50, y: 380, w: 1200, h: 250 }, { x: -5, y: 990, w: 3, h: 3 }] },
    ],
});
const TEXT_REPLY = '```json\n' + JSON.stringify({ questions: [{ label: '1', lines: [2, 2] }, { label: '2', lines: [3, 5] }] }) + '\n```';

function openAiReply(text: string) {
    return { choices: [{ message: { content: text }, finish_reason: 'stop' }] };
}

const providers: Array<{
    name: string;
    create: () => AIService;
    reply: (text: string) => void;
    request: () => { system: string; userText: string; image: string | null; images: string[] };
}> = [
    {
        name: 'OpenAI（含国产兼容渠道）',
        create: () => new OpenAIProvider({ apiKey: 'test-key', model: 'gpt-test' }),
        reply: (text) => mocks.openaiCreate.mockResolvedValueOnce(openAiReply(text)),
        request: () => {
            const body = mocks.openaiCreate.mock.calls.at(-1)![0];
            const content = body.messages[1].content;
            const parts = Array.isArray(content) ? content : [{ type: 'text', text: content }];
            return {
                system: body.messages[0].content,
                userText: parts.filter((part: { type: string }) => part.type === 'text').map((part: { text: string }) => part.text).join(''),
                image: parts.find((part: { type: string }) => part.type === 'image_url')?.image_url.url ?? null,
                images: parts.filter((part: { type: string }) => part.type === 'image_url').map((part: { image_url: { url: string } }) => part.image_url.url),
            };
        },
    },
    {
        name: 'Azure OpenAI',
        create: () => new AzureOpenAIProvider({ apiKey: 'test-key', endpoint: 'https://example.openai.azure.com', deploymentName: 'deploy' }),
        reply: (text) => mocks.azureCreate.mockResolvedValueOnce(openAiReply(text)),
        request: () => {
            const body = mocks.azureCreate.mock.calls.at(-1)![0];
            const content = body.messages[1].content;
            const parts = Array.isArray(content) ? content : [{ type: 'text', text: content }];
            return {
                system: body.messages[0].content,
                userText: parts.filter((part: { type: string }) => part.type === 'text').map((part: { text: string }) => part.text).join(''),
                image: parts.find((part: { type: string }) => part.type === 'image_url')?.image_url.url ?? null,
                images: parts.filter((part: { type: string }) => part.type === 'image_url').map((part: { image_url: { url: string } }) => part.image_url.url),
            };
        },
    },
    {
        name: 'Gemini',
        create: () => new GeminiProvider({ apiKey: 'test-key', model: 'gemini-test' }),
        reply: (text) => mocks.geminiGenerate.mockResolvedValueOnce({ text, candidates: [{ finishReason: 'STOP' }] }),
        request: () => {
            const body = mocks.geminiGenerate.mock.calls.at(-1)![0];
            const parts = Array.isArray(body.contents) ? body.contents : [{ text: body.contents }];
            const inline = parts.find((part: { inlineData?: { data: string; mimeType: string } }) => part.inlineData)?.inlineData;
            return {
                system: body.config.systemInstruction,
                userText: parts.filter((part: { text?: string }) => part.text).map((part: { text: string }) => part.text).join(''),
                image: inline ? `data:${inline.mimeType};base64,${inline.data}` : null,
                images: parts.filter((part: { inlineData?: { data: string; mimeType: string } }) => part.inlineData).map((part: { inlineData: { data: string; mimeType: string } }) => `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`),
            };
        },
    },
    {
        name: 'Anthropic（含 MiniMax Code 等兼容接口）',
        create: () => new AnthropicProvider({ apiKey: 'test-key', model: 'claude-test' }),
        reply: (text) => mocks.anthropicCreate.mockResolvedValueOnce({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: {} }),
        request: () => {
            const body = mocks.anthropicCreate.mock.calls.at(-1)![0];
            const content = body.messages[0].content;
            const parts = Array.isArray(content) ? content : [{ type: 'text', text: content }];
            const image = parts.find((part: { type: string }) => part.type === 'image');
            return {
                system: body.system,
                userText: parts.filter((part: { type: string }) => part.type === 'text').map((part: { text: string }) => part.text).join(''),
                image: image ? `data:${image.source.media_type};base64,${image.source.data}` : null,
                images: parts.filter((part: { type: string }) => part.type === 'image').map((part: { source: { media_type: string; data: string } }) => `data:${part.source.media_type};base64,${part.source.data}`),
            };
        },
    },
];

beforeEach(() => {
    // 每个用例只为当前提供商排队回复，清掉其他提供商未用完的排队
    for (const mock of [mocks.openaiCreate, mocks.azureCreate, mocks.geminiGenerate, mocks.anthropicCreate]) mock.mockReset();
});

describe.each(providers)('$name 分题', ({ create, reply, request }) => {
    it('图片分题把真实图片随请求发送，返回统一结构，区域按 0～1 校验', async () => {
        reply(IMAGE_REPLY);
        const result = await create().splitQuestions(imageInput);
        const sent = request();
        expect(sent.image).toBe(`data:image/jpeg;base64,${IMAGE_BASE64}`);
        expect(sent.system).toContain(QUESTION_SPLIT_CONTRACT_TITLE);
        expect(sent.system).toContain('配图');
        expect(sent.system).toContain('hasMistakeMark');
        expect(sent.system).toContain('isListening');
        expect(result.questions).toHaveLength(2);
        expect(result.questions[0]).toMatchObject({ label: '1', text: '如图，求长方形的面积。', hasFigure: true, hasMistakeMark: false, isListening: false, flags: [], regions: [{ x: 0.05, y: 0.04, width: 0.9, height: 0.3 }] });
        // 超出图片的部分裁掉，过小的区域丢弃
        expect(result.questions[1].regions).toEqual([{ x: 0.05, y: 0.38, width: 0.95, height: 0.25 }]);
        expect(result.warnings).toEqual([]);
    });

    it('多页分题把全部页图按页码顺序随请求发送，页码进入 data.pages，跨页题目合并、答案摘出', async () => {
        reply(JSON.stringify({
            quality: 'clear',
            questions: [
                {
                    label: '1', text: '求长方形面积。（2）求周长。',
                    regions: [{ page: 2, x: 0, y: 0, w: 900, h: 200 }, { page: 1, x: 0, y: 600, w: 900, h: 350 }],
                    answer: '12 平方米', analysis: '长乘宽。',
                },
                { label: '2', text: '计算 3 + 4。', regions: [{ page: 2, x: 0, y: 300, w: 900, h: 200 }], answer: '7' },
            ],
        }));
        const result = await create().splitQuestions({
            kind: 'image', imageBase64: '', mimeType: 'image/jpeg', language: 'zh',
            pages: [
                { page: 2, imageBase64: 'UEFHRTI=', mimeType: 'image/jpeg' },
                { page: 1, imageBase64: 'UEFHRTI=', mimeType: 'image/png' },
            ],
        });
        const sent = request();
        // 页图按页码升序发送（输入顺序无关）
        expect(sent.images).toEqual(['data:image/png;base64,UEFHRTI=', 'data:image/jpeg;base64,UEFHRTI=']);
        expect(sent.userText).toContain('"page":1');
        expect(sent.userText).toContain('"page":2');
        expect(sent.system).toContain('跨页');
        expect(sent.system).toContain('answer');
        expect(sent.system).toContain('hasMistakeMark');
        expect(sent.system).toContain('isListening');
        // 跨页题目仍是一道题；多页结果按首个区域的页码与纵坐标排序
        expect(result.questions).toHaveLength(2);
        expect(result.questions[0]).toMatchObject({
            label: '1', answer: '12 平方米', analysis: '长乘宽。',
            regions: [{ page: 1, x: 0, y: 0.6, width: 0.9, height: 0.35 }, { page: 2, x: 0, y: 0, width: 0.9, height: 0.2 }],
        });
        expect(result.questions[1]).toMatchObject({ label: '2', answer: '7', analysis: null });
    });

    it('文字分题不发送图片，题目文字由原文按行号拼回', async () => {
        reply(TEXT_REPLY);
        const result = await create().splitQuestions(textInput);
        const sent = request();
        expect(sent.image).toBeNull();
        expect(sent.userText).toContain('"n":3');
        expect(result.questions.map((question) => question.text)).toEqual(['计算 1 + 1。', '如图，求面积。\n（1）求长；\n（2）求宽。']);
        expect(result.ignored).toEqual(['标题']);
    });

    it('模型不支持图片时给出明确错误', async () => {
        const failure = new Error('400 Invalid content type. image_url is only supported by certain models; this model does not support image input');
        mocks.openaiCreate.mockRejectedValueOnce(failure);
        mocks.azureCreate.mockRejectedValueOnce(failure);
        mocks.geminiGenerate.mockRejectedValue(failure);
        mocks.anthropicCreate.mockRejectedValueOnce(failure);
        await expect(create().splitQuestions(imageInput)).rejects.toThrow('AI_IMAGE_NOT_SUPPORTED');
    });

    it('无法解析的回复按返回异常处理', async () => {
        reply('抱歉，我无法处理。');
        await expect(create().splitQuestions(imageInput)).rejects.toThrow(/AI_RESPONSE_ERROR/);
    });
});

describe('分题结果校验', () => {
    it('文字分题：越界、倒序、与其他题重叠的范围丢弃；公共材料可被多题引用，但不能与题干重叠', () => {
        const lines = ['阅读材料：某店上午卖 30 件，下午卖 45 件。', '1．全天卖多少件？', '2．下午多卖多少件？', '3．计算 9 - 3。', '多余的一行'];
        const result = parseQuestionSplit(JSON.stringify({ questions: [
            { lines: [2, 2], material: [1, 1] },
            { lines: [3, 3], material: [1, 1] },
            { lines: [3, 4], material: null },
            { lines: [4, 4], material: [3, 3] },
            { lines: [5, 2] },
            { lines: [0, 1] },
        ] }), { kind: 'text', lines, language: 'zh' });
        expect(result.questions.map((question) => [question.text, question.material])).toEqual([
            ['全天卖多少件？', '阅读材料：某店上午卖 30 件，下午卖 45 件。'],
            ['下午多卖多少件？', '阅读材料：某店上午卖 30 件，下午卖 45 件。'],
            ['计算 9 - 3。', null],
        ]);
        expect(result.ignored).toEqual(['多余的一行']);
    });

    it('JSON 被截断时只保留完整的题并提示', () => {
        const truncated = '{"quality":"clear","questions":[{"label":"1","text":"第一题 \\"引号\\" {括号}","regions":[{"x":0,"y":0,"w":500,"h":200}]},{"label":"2","text":"第二题被截';
        const result = parseQuestionSplit(truncated, { kind: 'image', imageBase64: 'x', mimeType: 'image/jpeg', language: 'zh' });
        expect(result.questions).toHaveLength(1);
        expect(result.questions[0].text).toBe('第一题 "引号" {括号}');
        expect(result.warnings).toContain('truncated');
    });

    it('单反斜杠 LaTeX 题目文本可解析', () => {
        const reply = '```json\n{"questions":[{"label":"1","text":"求 \\frac{1}{2} 的值","regions":[{"x":0,"y":0,"w":500,"h":200}]}]}\n```';
        const result = parseQuestionSplit(reply, { kind: 'image', imageBase64: 'x', mimeType: 'image/jpeg', language: 'zh' });
        expect(result.questions[0].text).toBe('求 \\frac{1}{2} 的值');
        expect(result.warnings).not.toContain('truncated');
    });

    it('图片分题：题干开头的题号与点后空格去掉（label 已单独记录）', () => {
        const result = parseQuestionSplit(JSON.stringify({ quality: 'clear', questions: [
            { label: '1', text: '1. 求长方形的面积。', regions: [{ x: 0, y: 0, w: 500, h: 200 }] },
            { label: '2', text: '2．计算 3 + 4。', regions: [{ x: 0, y: 300, w: 500, h: 200 }] },
            { label: '3', text: '1.5 米长的绳子还剩多少？', regions: [{ x: 0, y: 600, w: 500, h: 200 }] },
        ] }), imageInput);
        expect(result.questions.map((question) => question.text)).toEqual([
            '求长方形的面积。',
            '计算 3 + 4。',
            '1.5 米长的绳子还剩多少？',
        ]);
    });

    it('图片分题：没有区域的题标记未定位，看不清与不完整如实标记，模糊照片给出提示', () => {
        const result = parseQuestionSplit(JSON.stringify({ quality: 'blurry', questions: [
            { label: '3', text: '看不清', regions: [], unclear: true, partial: true },
            { text: '', regions: [] },
        ] }), { kind: 'image', imageBase64: 'x', mimeType: 'image/jpeg', language: 'zh' });
        expect(result.questions).toEqual([expect.objectContaining({ label: '3', flags: ['unclear', 'partial', 'unlocated'], regions: [] })]);
        expect(result.warnings).toEqual(['blurry']);
    });

    it('空结果返回空列表，题数超过上限时截断并提示', () => {
        expect(parseQuestionSplit('{"questions":[]}', textInput).questions).toEqual([]);
        const many = parseQuestionSplit(JSON.stringify({ questions: Array.from({ length: 70 }, (_, index) => ({ text: `题 ${index}`, regions: [{ x: 0, y: index * 10, w: 1000, h: 10 }] })) }), imageInput);
        expect(many.questions).toHaveLength(60);
        expect(many.warnings).toContain('tooMany');
        // 多出的题不静默丢弃
        expect(many.ignored).toEqual(Array.from({ length: 10 }, (_, index) => `题 ${index + 60}`));
    });

    it('区域坐标规范化', () => {
        expect(normalizeSplitRegion({ x: '100', y: 200, w: 300, h: 400 })).toEqual({ x: 0.1, y: 0.2, width: 0.3, height: 0.4 });
        expect(normalizeSplitRegion({ x: 900, y: 900, w: 500, h: 500 })).toEqual({ x: 0.9, y: 0.9, width: 0.1, height: 0.1 });
        expect(normalizeSplitRegion({ x: 0, y: 0, w: 5, h: 500 })).toBeNull();
        expect(normalizeSplitRegion({ x: 'a', y: 0, w: 100, h: 100 })).toBeNull();
        expect(normalizeSplitRegion(null)).toBeNull();
    });

    it('多页分题：不在页码清单内的区域丢弃；没有有效区域的题标记未定位', () => {
        const pagesInput: QuestionSplitInput = {
            kind: 'image', imageBase64: '', mimeType: 'image/jpeg', language: 'zh',
            pages: [{ page: 1, imageBase64: 'x', mimeType: 'image/jpeg' }, { page: 2, imageBase64: 'y', mimeType: 'image/jpeg' }],
        };
        const result = parseQuestionSplit(JSON.stringify({ quality: 'clear', questions: [
            { label: '1', text: '第一题', regions: [{ page: 1, x: 0, y: 0, w: 500, h: 200 }, { page: 9, x: 0, y: 0, w: 500, h: 200 }] },
            { label: '2', text: '第二题', regions: [{ page: 9, x: 0, y: 0, w: 500, h: 200 }] },
        ] }), pagesInput);
        expect(result.questions[0].regions).toEqual([{ page: 1, x: 0, y: 0, width: 0.5, height: 0.2 }]);
        expect(result.questions[1]).toMatchObject({ regions: [], flags: ['unlocated'] });
    });

    it('单图分题忽略模型给出的页码（没有页码清单时不校验页码，也不写入区域）', () => {
        const result = parseQuestionSplit(JSON.stringify({ questions: [
            { label: '1', text: '题目', regions: [{ page: 3, x: 0, y: 0, w: 500, h: 200 }] },
        ] }), imageInput);
        expect(result.questions[0].regions).toEqual([{ x: 0, y: 0, width: 0.5, height: 0.2 }]);
    });

    it('图片分题解析 hasMistakeMark 与 isListening 标记，缺失或为空时默认 false；文字分题固定为 false', () => {
        const imgResult = parseQuestionSplit(JSON.stringify({
            quality: 'clear',
            questions: [
                { label: '1', text: '听录音选答案', regions: [{ x: 0, y: 0, w: 500, h: 200 }], isListening: true, hasMistakeMark: false },
                { label: '2', text: '解方程 x + 1 = 3', regions: [{ x: 0, y: 250, w: 500, h: 200 }], hasMistakeMark: true },
                { label: '3', text: '计算 2 + 2', regions: [{ x: 0, y: 500, w: 500, h: 200 }], hasMistakeMark: null, isListening: null },
            ],
        }), imageInput);
        expect(imgResult.questions.map((q) => ({ label: q.label, hasMistakeMark: q.hasMistakeMark, isListening: q.isListening }))).toEqual([
            { label: '1', hasMistakeMark: false, isListening: true },
            { label: '2', hasMistakeMark: true, isListening: false },
            { label: '3', hasMistakeMark: false, isListening: false },
        ]);

        const textResult = parseQuestionSplit(TEXT_REPLY, textInput);
        expect(textResult.questions.every((q) => q.hasMistakeMark === false && q.isListening === false)).toBe(true);
    });
});
