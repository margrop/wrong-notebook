// @vitest-environment node
/**
 * MCP Streamable HTTP 端点（真实 SQLite）：
 * API Key 鉴权、初始化与工具清单、工具调用读写错题、无状态 JSON 响应与 GET 405。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
    scheduleMasteryEvaluation: vi.fn(),
    generateSimilarQuestion: vi.fn(),
    gradeAnswer: vi.fn(),
    reanswerQuestion: vi.fn(),
    analyzeImage: vi.fn(),
    suggestKnowledgeTags: vi.fn(),
    generateFigureSvg: vi.fn(),
    fixLatex: vi.fn(),
    generateSvgAnimation: vi.fn(),
    analyzeForGeogebra: vi.fn(),
    splitQuestions: vi.fn(),
    consumeAiQuota: vi.fn(),
    selectBankQuestion: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ get prisma() { return mocks.prisma; } }));
vi.mock('@/lib/ai', () => ({
    getAIService: () => ({
        generateSimilarQuestion: mocks.generateSimilarQuestion,
        gradeAnswer: mocks.gradeAnswer,
        reanswerQuestion: mocks.reanswerQuestion,
        analyzeImage: mocks.analyzeImage,
        suggestKnowledgeTags: mocks.suggestKnowledgeTags,
        generateFigureSvg: mocks.generateFigureSvg,
        fixLatex: mocks.fixLatex,
        generateSvgAnimation: mocks.generateSvgAnimation,
        analyzeForGeogebra: mocks.analyzeForGeogebra,
        splitQuestions: mocks.splitQuestions,
    }),
}));
vi.mock('@/lib/ai-quota', () => ({ consumeAiQuota: mocks.consumeAiQuota }));
vi.mock('@/lib/question-bank/selection', () => ({ selectBankQuestion: mocks.selectBankQuestion }));
vi.mock('@/lib/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock('@/lib/mastery', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@/lib/mastery')>()),
    scheduleMasteryEvaluation: mocks.scheduleMasteryEvaluation,
}));

import { POST as MCP_POST, GET as MCP_GET } from '@/app/api/mcp/route';
import { createErrorResponse } from '@/lib/api-errors';
import { resetBackgroundTasksForTest } from '@/lib/background-tasks';
import { waitForImportTaskForTest } from '@/lib/import/import-tasks';
import { mcpAuthFailureIpLimiter, mcpIpLimiter } from '@/lib/rate-limit';

let database: PrismaClient;
let directory: string;

const API_KEY = 'test-mcp-key';
const PNG_DATA_URI = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** 完整的 AI 题目结果（ParsedQuestion），供 generate_variant 的 AI mock 使用 */
function aiQuestion(overrides: Record<string, unknown> = {}) {
    return {
        questionText: '求解 3x = 9',
        answerText: 'x = 3',
        analysis: '两边除以 3 得 x = 3',
        wrongAnswerText: '',
        mistakeAnalysis: '',
        mistakeStatus: 'unknown',
        subject: '数学',
        knowledgePoints: ['一元一次方程'],
        requiresImage: false,
        difficultyStars: 2,
        questionType: 'calculation',
        gradeSemester: '七年级上',
        hasFigure: false,
        figureSvg: null,
        ...overrides,
    };
}

function mcpRequest(body: object, headers: Record<string, string> = {}) {
    return new Request('http://localhost/api/mcp', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json, text/event-stream',
            'Authorization': `Bearer ${API_KEY}`,
            ...headers,
        },
    });
}

async function callTool(name: string, args: object = {}) {
    const response = await MCP_POST(mcpRequest({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name, arguments: args },
    }));
    expect(response.status).toBe(200);
    return response.json() as Promise<{
        result?: { content: { type: string; text: string }[]; isError?: boolean };
        error?: { code: number; message: string };
    }>;
}

/** 从工具文本内容解析 JSON */
function toolJson(result: { content: { type: string; text: string }[] }) {
    return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

/** AI 重新解题的 mock 结果，满足 ParsedQuestion 校验 */
function reanswerResult(overrides: Record<string, unknown> = {}) {
    return {
        answerText: 'x = 3',
        analysis: '两边除以 3',
        knowledgePoints: ['一元一次方程'],
        wrongAnswerText: '',
        mistakeAnalysis: '',
        mistakeStatus: 'unknown',
        subject: '数学',
        difficultyStars: 2,
        questionType: 'calculation',
        gradeSemester: '七年级上',
        ...overrides,
    };
}

/** 轮询异步 AI 任务直到结束，返回 get_background_task 的 JSON */
async function waitForBackgroundTask(id: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
        const response = await callTool('get_background_task', { id });
        expect(response.result?.isError).toBeFalsy();
        const data = toolJson(response.result!) as { status: string; result?: Record<string, unknown> };
        if (data.status !== 'running') return data;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('background task did not finish in time');
}

/** 通过 add_question 创建一道错题，返回其 id */
async function addErrorItem(questionText = '解方程 x+1=2') {
    const response = await callTool('add_question', {
        notebookId: 'math',
        questionText,
        answerText: 'x=1',
        analysis: '移项后得到 x=1',
        knowledgePoints: ['一元一次方程'],
        gradeSemester: '七年级上',
        difficultyStars: 2,
    });
    const data = toolJson(response.result!) as { question: { id: string } };
    return data.question.id;
}

/** 创建他人错题本并共享给 MCP 固定账号（user-1），返回其中的错题 */
async function createSharedQuestion(role: 'read' | 'edit') {
    const owner = await database.user.create({
        data: { id: 'owner-2', email: 'owner2@example.com', password: 'test-only', name: 'Owner2', masteryThreshold: 50 },
    });
    const notebook = await database.subject.create({
        data: {
            id: 'shared-math',
            name: '共享数学',
            userId: owner.id,
            subjectKey: 'math',
            tagSet: 'default',
            stage: 'junior_high',
        },
    });
    const item = await database.errorItem.create({
        data: {
            id: 'shared-item',
            shortId: 'abc123',
            userId: owner.id,
            subjectId: notebook.id,
            originalImageUrl: 'data:image/png;base64,AA==',
            questionText: '共享错题',
            answerText: '42',
            gradeSemester: '七年级上',
        },
    });
    await database.notebookShare.create({
        data: { subjectId: notebook.id, memberId: 'user-1', invitedById: owner.id, role, status: 'active' },
    });
    return item;
}

beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'wrong-notebook-mcp-test-'));
    const url = `file:${join(directory, 'test.db')}`;
    execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
        env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe',
    });
    database = new PrismaClient({ datasources: { db: { url } } });
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    mocks.scheduleMasteryEvaluation.mockReset();
    mocks.generateSimilarQuestion.mockReset();
    mocks.gradeAnswer.mockReset();
    mocks.reanswerQuestion.mockReset();
    mocks.analyzeImage.mockReset();
    mocks.suggestKnowledgeTags.mockReset();
    mocks.generateFigureSvg.mockReset();
    mocks.fixLatex.mockReset();
    mocks.generateSvgAnimation.mockReset();
    mocks.analyzeForGeogebra.mockReset();
    mocks.splitQuestions.mockReset();
    mocks.consumeAiQuota.mockReset();
    mocks.selectBankQuestion.mockReset();
    mocks.consumeAiQuota.mockResolvedValue(null);
    resetBackgroundTasksForTest();
    vi.stubEnv('MCP_API_KEY', API_KEY);
    vi.stubEnv('MCP_USER_EMAIL', 'mcp@example.com');
    vi.stubEnv('MCP_ALLOWED_EMAILS', '');
    await database.user.deleteMany();
    await database.user.create({
        data: { id: 'user-1', email: 'mcp@example.com', password: 'test-only', masteryThreshold: 50 },
    });
    await database.subject.create({
        data: {
            id: 'math', name: '数学', userId: 'user-1', subjectKey: 'math', tagSet: 'default', stage: 'junior_high',
        },
    });
});

afterAll(async () => {
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

describe('MCP 服务', () => {
    it('密钥错误返回 401', async () => {
        const response = await MCP_POST(mcpRequest(
            { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
            { 'Authorization': 'Bearer wrong-key' },
        ));
        expect(response.status).toBe(401);
        const body = await response.json() as { error: { message: string } };
        expect(body.error.message).toContain('invalid MCP API key');
    });

    it('未配置密钥时返回 503', async () => {
        vi.stubEnv('MCP_API_KEY', '');
        const response = await MCP_POST(mcpRequest(
            { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        ));
        expect(response.status).toBe(503);
    });

    it('MCP_USER_EMAIL 为邮箱时规范化大小写且不回退匹配其他用户的 name', async () => {
        await database.user.create({
            data: { id: 'user-2', email: 'other@example.com', name: 'MCP@EXAMPLE.COM', password: 'test-only' },
        });
        vi.stubEnv('MCP_USER_EMAIL', 'MCP@EXAMPLE.COM');

        const init = await MCP_POST(mcpRequest(
            { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        ));
        expect(init.status).toBe(200);

        const notebooks = toolJson((await callTool('list_notebooks')).result!) as {
            notebooks: { id: string; role: string }[];
        };
        expect(notebooks.notebooks).toContainEqual(expect.objectContaining({ id: 'math', role: 'owner' }));
    });

    it('MCP_USER_EMAIL 按用户名命中多个启用账号时拒绝认证', async () => {
        await database.user.createMany({ data: [
            { id: 'dup-1', email: 'dup1@example.com', name: 'DupName', password: 'test-only' },
            { id: 'dup-2', email: 'dup2@example.com', name: 'DupName', password: 'test-only' },
        ] });
        vi.stubEnv('MCP_USER_EMAIL', 'DupName');

        const response = await MCP_POST(mcpRequest(
            { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        ));

        expect(response.status).toBe(401);
        const body = await response.json() as { error: { message: string } };
        expect(body.error.message).toContain('multiple active usernames');
    });

    it('同一 IP 连续鉴权失败 20 次后返回 429 与 Retry-After', async () => {
        const ip = '203.0.113.20';
        mcpAuthFailureIpLimiter.reset(ip);
        mcpIpLimiter.reset(ip);
        const body = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } };
        for (let i = 0; i < 20; i++) {
            const response = await MCP_POST(mcpRequest(body, { 'x-forwarded-for': ip, 'Authorization': 'Bearer wrong-key' }));
            expect(response.status).toBe(401);
        }
        // 锁定后即使密钥正确也先按 IP 拒绝
        const limited = await MCP_POST(mcpRequest(body, { 'x-forwarded-for': ip }));
        expect(limited.status).toBe(429);
        expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
        const payload = await limited.json() as { error: { code: number; message: string } };
        expect(payload.error.code).toBe(-32001);
        expect(payload.error.message).toContain('authentication');
        mcpAuthFailureIpLimiter.reset(ip);
        mcpIpLimiter.reset(ip);
    });

    it('同一 IP 每分钟超过 120 个请求返回 429 与 Retry-After', async () => {
        const ip = '203.0.113.21';
        mcpAuthFailureIpLimiter.reset(ip);
        mcpIpLimiter.reset(ip);
        for (let i = 0; i < 120; i++) mcpIpLimiter.hit(ip);
        const limited = await MCP_POST(mcpRequest(
            { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
            { 'x-forwarded-for': ip },
        ));
        expect(limited.status).toBe(429);
        expect(Number(limited.headers.get('Retry-After'))).toBeGreaterThan(0);
        const payload = await limited.json() as { error: { code: number; message: string } };
        expect(payload.error.code).toBe(-32000);
        expect(payload.error.message).toContain('Too many MCP requests');
        mcpIpLimiter.reset(ip);
    });

    it('鉴权成功后清零同一 IP 的失败计数，偶发错误密钥不累积', async () => {
        const ip = '203.0.113.22';
        mcpAuthFailureIpLimiter.reset(ip);
        mcpIpLimiter.reset(ip);
        const body = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } };
        for (let i = 0; i < 19; i++) {
            await MCP_POST(mcpRequest(body, { 'x-forwarded-for': ip, 'Authorization': 'Bearer wrong-key' }));
        }
        const ok = await MCP_POST(mcpRequest(body, { 'x-forwarded-for': ip }));
        expect(ok.status).toBe(200);
        // 若未清零，这次失败会把计数推到 20 并锁定
        const lastFailure = await MCP_POST(mcpRequest(body, { 'x-forwarded-for': ip, 'Authorization': 'Bearer wrong-key' }));
        expect(lastFailure.status).toBe(401);
        expect(mcpAuthFailureIpLimiter.retryAfter(ip)).toBe(0);
        mcpAuthFailureIpLimiter.reset(ip);
        mcpIpLimiter.reset(ip);
    });

    it('初始化返回服务信息，工具清单包含全部工具', async () => {
        const init = await MCP_POST(mcpRequest({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } },
        }, { 'Accept': 'application/json' }));
        expect(init.status).toBe(200);
        const initBody = await init.json() as { result: { protocolVersion: string; serverInfo: { name: string } } };
        expect(initBody.result.serverInfo.name).toBe('wrong-notebook');
        expect(initBody.result.protocolVersion).toBeTruthy();

        const list = await MCP_POST(mcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' }));
        const listBody = await list.json() as { result: { tools: { name: string }[] } };
        const names = listBody.result.tools.map((tool) => tool.name);
        expect(names).toEqual(expect.arrayContaining([
            'list_notebooks',
            'create_notebook',
            'list_questions',
            'get_question',
            'add_question',
            'list_tags',
            'list_due_reviews',
            'get_weak_tags',
            'record_practice_result',
            'generate_variant',
            'get_variant',
            'grade_answer',
            'create_exam',
            'get_exam',
            'record_exam_results',
            'list_review_candidates',
            'get_mastery_stats',
            'add_questions_batch',
            'update_questions_batch',
            'delete_questions_batch',
            'move_questions_batch',
            'create_import_task',
            'get_import_task',
            'retry_import_task',
            'analyze_question',
            'reanswer_question',
            'retag_question',
            'redraw_figure',
            'fix_latex',
            'generate_svg_animation',
            'analyze_geogebra',
            'split_questions',
            'get_background_task',
            'list_routable_accounts',
        ]));
    });

    it('MCP_ALLOWED_EMAILS 允许按 account 切换目标账号', async () => {
        await database.user.create({
            data: { id: 'child-1', email: 'child@example.com', name: '小明', password: 'test-only', masteryThreshold: 50 },
        });
        await database.subject.create({
            data: { id: 'child-math', name: '数学', userId: 'child-1', subjectKey: 'math', tagSet: 'default', stage: 'junior_high' },
        });
        vi.stubEnv('MCP_ALLOWED_EMAILS', 'child@example.com');

        const accounts = toolJson((await callTool('list_routable_accounts')).result!) as {
            defaultAccount: { email: string };
            routingEnabled: boolean;
            accounts: { email: string }[];
        };
        expect(accounts.routingEnabled).toBe(true);
        expect(accounts.defaultAccount.email).toBe('mcp@example.com');
        expect(accounts.accounts.map((account) => account.email)).toEqual(
            expect.arrayContaining(['mcp@example.com', 'child@example.com']),
        );

        const childNotebooks = toolJson((await callTool('list_notebooks', { account: 'child@example.com' })).result!) as {
            notebooks: { id: string }[];
        };
        expect(childNotebooks.notebooks.map((notebook) => notebook.id)).toEqual(['child-math']);
        const defaultNotebooks = toolJson((await callTool('list_notebooks')).result!) as { notebooks: { id: string }[] };
        expect(defaultNotebooks.notebooks.map((notebook) => notebook.id)).toEqual(['math']);
    });

    it('未配置 MCP_ALLOWED_EMAILS 时指定其他账号返回工具错误', async () => {
        await database.user.create({
            data: { id: 'child-1', email: 'child@example.com', password: 'test-only' },
        });

        const response = await callTool('list_notebooks', { account: 'child@example.com' });
        expect(response.result?.isError).toBe(true);
        expect(response.result?.content[0].text).toContain('MCP_ALLOWED_EMAILS is not configured');
    });

    it('account 不在 MCP_ALLOWED_EMAILS 白名单时返回工具错误', async () => {
        await database.user.createMany({ data: [
            { id: 'child-1', email: 'child@example.com', password: 'test-only' },
            { id: 'other-1', email: 'other@example.com', password: 'test-only' },
        ] });
        vi.stubEnv('MCP_ALLOWED_EMAILS', 'child@example.com');

        const response = await callTool('list_notebooks', { account: 'other@example.com' });
        expect(response.result?.isError).toBe(true);
        expect(response.result?.content[0].text).toContain('not listed in MCP_ALLOWED_EMAILS');
    });

    it('list_notebooks 返回当前账号的错题本', async () => {
        const response = await callTool('list_notebooks');
        const data = toolJson(response.result!) as { notebooks: { id: string; questionCount: number }[] };
        expect(data.notebooks).toEqual([
            expect.objectContaining({ id: 'math', questionCount: 0 }),
        ]);
    });

    it('add_question 写入错题与标签，重复题记录为 duplicate', async () => {
        const first = await callTool('add_question', {
            notebookId: 'math',
            questionText: '解方程 x+1=2',
            answerText: 'x=1',
            analysis: '移项后得到 x=1',
            knowledgePoints: ['一元一次方程'],
            gradeSemester: '七年级上',
            difficultyStars: 2,
        });
        const firstData = toolJson(first.result!) as {
            status: string;
            question: { id: string; shortId: string; tags: { name: string }[] };
        };
        expect(firstData.status).toBe('created');
        expect(firstData.question.tags).toEqual([expect.objectContaining({ name: '一元一次方程' })]);

        const stored = await database.errorItem.findUnique({ where: { id: firstData.question.id } });
        expect(stored?.questionText).toBe('解方程 x+1=2');
        expect(stored?.gradeSemester).toBe('七年级上');

        const second = await callTool('add_question', {
            notebookId: 'math',
            questionText: '解方程 x+1=2',
            answerText: 'x=1',
            analysis: '移项后得到 x=1',
            knowledgePoints: ['一元一次方程'],
            gradeSemester: '七年级上',
        });
        const secondData = toolJson(second.result!) as { status: string; question: { duplicate: boolean; id: string } };
        expect(secondData.status).toBe('duplicate');
        expect(secondData.question.id).toBe(firstData.question.id);
        expect(secondData.question.duplicate).toBe(true);
    });

    it('add_question 接受 figureImage 与 figureSource，内嵌位图 SVG 保留', async () => {
        const embeddedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="${PNG_DATA_URI}" width="10" height="10"/></svg>`;
        const response = await callTool('add_question', {
            notebookId: 'math',
            questionText: '如图，求面积',
            originalImageUrl: PNG_DATA_URI,
            figureSvg: embeddedSvg,
            figureImage: PNG_DATA_URI,
            figureSource: 'image',
            gradeSemester: '七年级上',
        });
        const data = toolJson(response.result!) as { status: string; question: { id: string } };
        expect(data.status).toBe('created');

        const stored = await database.errorItem.findUnique({ where: { id: data.question.id } });
        expect(stored?.figureSvg).toBe(embeddedSvg);
        expect(stored?.figureImage).toBe(PNG_DATA_URI);
        expect(stored?.figureSource).toBe('image');
    });

    it('add_questions_batch 逐条写入，重复题与失败条目不互相影响', async () => {
        const response = await callTool('add_questions_batch', {
            notebookId: 'math',
            questions: [
                { questionText: '解方程 2x=4', answerText: 'x=2', gradeSemester: '七年级上', knowledgePoints: ['一元一次方程'] },
                { questionText: '计算 1+1', answerText: '2', gradeSemester: '七年级上' },
                { questionText: '解方程 2x=4', answerText: 'x=2', gradeSemester: '七年级上' },
            ],
        });
        const data = toolJson(response.result!) as {
            total: number; created: number; duplicate: number; failed: number;
            results: { index: number; status: string; questionId?: string; shortId?: string }[];
        };
        expect(data.total).toBe(3);
        expect(data.created).toBe(2);
        expect(data.duplicate).toBe(1);
        expect(data.failed).toBe(0);
        expect(data.results.map((item) => item.status)).toEqual(['created', 'created', 'duplicate']);
        expect(data.results[0].shortId).toBeTruthy();

        const stored = await database.errorItem.findMany({ where: { userId: 'user-1' } });
        expect(stored).toHaveLength(2);
    });

    it('update_questions_batch 按 CUID/短 ID 更新字段并返回失败条目', async () => {
        const created = await callTool('add_questions_batch', {
            notebookId: 'math',
            questions: [
                { questionText: '计算 3+3', answerText: '6', gradeSemester: '七年级上' },
                { questionText: '计算 4+4', answerText: '8', gradeSemester: '七年级上' },
            ],
        });
        const createdData = toolJson(created.result!) as { results: { questionId: string; shortId: string }[] };
        const firstId = createdData.results[0].questionId;
        const secondShortId = createdData.results[1].shortId;

        const response = await callTool('update_questions_batch', {
            ids: [firstId, secondShortId, 'missing-question'],
            source: '期中试卷',
            gradeSemester: '七年级下',
            knowledgePoints: ['一元二次方程'],
            questionType: 'calculation',
            difficultyStars: 3,
        });
        const data = toolJson(response.result!) as {
            total: number; updated: number; failed: number;
            results: { id: string; status: string; tags?: string[] }[];
        };
        expect(data.total).toBe(3);
        expect(data.updated).toBe(2);
        expect(data.failed).toBe(1);
        expect(data.results[0].tags).toContain('一元二次方程');

        const stored = await database.errorItem.findUnique({ where: { id: firstId }, include: { tags: true } });
        expect(stored?.source).toBe('期中试卷');
        expect(stored?.gradeSemester).toBe('七年级下');
        expect(stored?.difficultyStars).toBe(3);
        expect(stored?.questionType).toBe('calculation');
        expect(stored?.tags.map((tag) => tag.name)).toContain('一元二次方程');
    });

    it('move_questions_batch 与 delete_questions_batch 支持短 ID 与失败清单', async () => {
        await database.subject.create({
            data: { id: 'english', name: '英语', userId: 'user-1', subjectKey: 'english', tagSet: 'default', stage: 'junior_high' },
        });
        const created = await callTool('add_questions_batch', {
            notebookId: 'math',
            questions: [
                { questionText: '翻译 apple', answerText: '苹果', gradeSemester: '七年级上' },
                { questionText: '翻译 book', answerText: '书', gradeSemester: '七年级上' },
            ],
        });
        const createdData = toolJson(created.result!) as { results: { questionId: string; shortId: string }[] };
        const firstId = createdData.results[0].questionId;
        const secondShortId = createdData.results[1].shortId;

        const moved = await callTool('move_questions_batch', {
            ids: [firstId, secondShortId, 'missing-question'],
            subjectId: 'english',
        });
        const movedData = toolJson(moved.result!) as { moved: number; failed: string[] };
        expect(movedData.moved).toBe(2);
        expect(movedData.failed).toEqual(['missing-question']);
        expect((await database.errorItem.findUnique({ where: { id: firstId } }))?.subjectId).toBe('english');

        const deleted = await callTool('delete_questions_batch', { ids: [firstId, secondShortId] });
        const deletedData = toolJson(deleted.result!) as { deleted: number; failed: string[] };
        expect(deletedData.deleted).toBe(2);
        expect(deletedData.failed).toEqual([]);
        expect(await database.errorItem.findUnique({ where: { id: firstId } })).toBeNull();
    });

    it('create_import_task 创建文字任务，get_import_task 读取结果并可重试', async () => {
        mocks.reanswerQuestion.mockResolvedValue({
            answerText: 'x = 3',
            analysis: '两边除以 3',
            knowledgePoints: ['一元一次方程'],
            wrongAnswerText: '',
            mistakeAnalysis: '',
            mistakeStatus: 'unknown',
            subject: '数学',
            difficultyStars: 2,
            questionType: 'calculation',
            gradeSemester: '七年级上',
        });

        const created = await callTool('create_import_task', {
            questionText: '求解 3x=9',
            notebookId: 'math',
            mode: 'auto',
        });
        const createdData = toolJson(created.result!) as { created: boolean; task: { id: string; status: string } };
        expect(createdData.created).toBe(true);
        expect(createdData.task.id).toBeTruthy();

        await waitForImportTaskForTest(createdData.task.id);
        expect(mocks.reanswerQuestion).toHaveBeenCalled();
        const detail = await callTool('get_import_task', { id: createdData.task.id });
        const detailData = toolJson(detail.result!) as {
            status: string; result: { answerText: string } | null; errorItemId: string | null; error: string | null;
        };
        expect(detailData.status, JSON.stringify(detailData)).toBe('saved');
        expect(detailData.result?.answerText).toBe('x = 3');
        expect(detailData.errorItemId).toBeTruthy();

        await database.importTask.update({
            where: { id: createdData.task.id },
            data: { status: 'failed', error: 'AI_TIMEOUT_ERROR', result: null, errorItemId: null, finishedAt: new Date() },
        });
        const retried = await callTool('retry_import_task', { id: createdData.task.id });
        const retriedData = toolJson(retried.result!) as { task: { id: string; status: string } };
        expect(retriedData.task.id).toBe(createdData.task.id);
        await waitForImportTaskForTest(createdData.task.id);
        expect((await database.importTask.findUnique({ where: { id: createdData.task.id } }))?.status).toBe('saved');
    });

    it('list_questions 与 get_question 读取已保存的错题', async () => {
        await callTool('add_question', {
            notebookId: 'math',
            questionText: '计算 2+2',
            answerText: '4',
            gradeSemester: '七年级上',
        });

        const list = await callTool('list_questions', { notebookId: 'math', query: '2+2' });
        const listData = toolJson(list.result!) as { total: number; items: { id: string; shortId: string; questionText: string }[] };
        expect(listData.total).toBe(1);
        expect(listData.items[0].questionText).toBe('计算 2+2');

        const detail = await callTool('get_question', { id: listData.items[0].shortId });
        const detailData = toolJson(detail.result!) as { question: { answerText: string; subject: { name: string } } };
        expect(detailData.question.answerText).toBe('4');
        expect(detailData.question.subject.name).toBe('数学');
    });

    it('共享错题本可读：list_notebooks 带角色，list_questions 与 get_question 一致', async () => {
        await createSharedQuestion('read');

        const notebooks = toolJson((await callTool('list_notebooks')).result!) as {
            notebooks: { id: string; role: string }[];
        };
        expect(notebooks.notebooks).toContainEqual(expect.objectContaining({ id: 'math', role: 'owner' }));
        expect(notebooks.notebooks).toContainEqual(expect.objectContaining({ id: 'shared-math', role: 'read' }));

        const list = await callTool('list_questions', {});
        const listData = toolJson(list.result!) as { items: { id: string; questionText: string }[] };
        expect(listData.items).toContainEqual(expect.objectContaining({ id: 'shared-item', questionText: '共享错题' }));

        const detail = await callTool('get_question', { id: 'abc123' });
        const detailData = toolJson(detail.result!) as { question: { questionText: string; subject: { name: string } } };
        expect(detailData.question.questionText).toBe('共享错题');
        expect(detailData.question.subject.name).toBe('共享数学');
    });

    it('只读共享成员通过 MCP 写入被拒绝，可编辑成员可修改', async () => {
        await createSharedQuestion('read');

        const add = await callTool('add_question', { notebookId: 'shared-math', questionText: '只读成员新增' });
        expect(add.result?.isError).toBe(true);
        expect(add.result?.content[0].text).toContain('not writable');

        const update = await callTool('update_questions_batch', { ids: ['abc123'], source: '只读修改' });
        const updateData = toolJson(update.result!) as { updated: number; failed: number; results: { error?: string }[] };
        expect(updateData.updated).toBe(0);
        expect(updateData.failed).toBe(1);
        expect(updateData.results[0].error).toContain('not writable');

        const deleted = await callTool('delete_questions_batch', { ids: ['abc123'] });
        const deleteData = toolJson(deleted.result!) as { deleted: number; failed: string[] };
        expect(deleteData.deleted).toBe(0);
        expect(deleteData.failed).toEqual(['abc123']);

        const moved = await callTool('move_questions_batch', { ids: ['abc123'], subjectId: 'math' });
        const moveData = toolJson(moved.result!) as { moved: number; failed: string[] };
        expect(moveData.moved).toBe(0);
        expect(moveData.failed).toEqual(['abc123']);
        expect(await database.errorItem.findUnique({ where: { id: 'shared-item' } })).not.toBeNull();

        await database.notebookShare.update({
            where: { subjectId_memberId: { subjectId: 'shared-math', memberId: 'user-1' } },
            data: { role: 'edit' },
        });
        const edited = await callTool('update_questions_batch', { ids: ['abc123'], source: '可编辑修改' });
        const editedData = toolJson(edited.result!) as { updated: number; failed: number };
        expect(editedData.updated).toBe(1);
        expect(editedData.failed).toBe(0);
        expect((await database.errorItem.findUnique({ where: { id: 'shared-item' } }))?.source).toBe('可编辑修改');
    });

    it('共享错题本被降级或移除后 MCP AI 写工具与练习工具按角色拦截', async () => {
        await createSharedQuestion('read');

        const writeTools: [string, Record<string, unknown>][] = [
            ['reanswer_question', { id: 'abc123' }],
            ['retag_question', { id: 'abc123' }],
            ['redraw_figure', { id: 'abc123' }],
            ['fix_latex', { id: 'abc123' }],
            ['generate_svg_animation', { id: 'abc123' }],
            ['analyze_geogebra', { id: 'abc123' }],
        ];
        for (const [name, args] of writeTools) {
            const response = await callTool(name, args);
            expect(response.result?.isError).toBe(true);
            expect(response.result?.content[0].text).toContain('not writable');
        }
        expect(mocks.reanswerQuestion).not.toHaveBeenCalled();
        expect(mocks.suggestKnowledgeTags).not.toHaveBeenCalled();
        expect(mocks.generateFigureSvg).not.toHaveBeenCalled();
        expect(mocks.fixLatex).not.toHaveBeenCalled();
        expect(mocks.generateSvgAnimation).not.toHaveBeenCalled();
        expect(mocks.analyzeForGeogebra).not.toHaveBeenCalled();
        expect(await database.errorItem.findUnique({
            where: { id: 'shared-item' },
            select: { answerText: true, figureSvg: true, svgAnimation: true, geogebraCommands: true },
        })).toMatchObject({ answerText: '42', figureSvg: null, svgAnimation: null, geogebraCommands: null });

        // 只读成员可通过练习工具记录自己的作答，但错题掌握度不变
        const masteryFields = { masteryProbability: true, masteryLevel: true, masterySource: true, masteryReason: true, masteryEvaluatedAt: true } as const;
        const masteryBefore = await database.errorItem.findUnique({ where: { id: 'shared-item' }, select: masteryFields });
        const recorded = await callTool('record_practice_result', { errorItemId: 'abc123', result: 'correct' });
        expect(recorded.result?.isError).toBeFalsy();
        expect(await database.errorItem.findUnique({ where: { id: 'shared-item' }, select: masteryFields })).toEqual(masteryBefore);

        // 提升为可编辑成员后可以正常改写
        await database.notebookShare.update({
            where: { subjectId_memberId: { subjectId: 'shared-math', memberId: 'user-1' } },
            data: { role: 'edit' },
        });
        mocks.reanswerQuestion.mockResolvedValue(reanswerResult({ answerText: '成员重新解答' }));
        const edited = await callTool('reanswer_question', { id: 'abc123' });
        const editedData = toolJson(edited.result!) as { saved: boolean };
        expect(editedData.saved).toBe(true);
        expect((await database.errorItem.findUnique({ where: { id: 'shared-item' } }))?.answerText).toBe('成员重新解答');

        // 移除共享后，读写练习工具都不能再基于该题
        await database.notebookShare.delete({
            where: { subjectId_memberId: { subjectId: 'shared-math', memberId: 'user-1' } },
        });
        mocks.consumeAiQuota.mockClear();
        const readTools: [string, Record<string, unknown>][] = [
            ['generate_variant', { errorItemId: 'abc123' }],
            ['get_variant', { errorItemId: 'abc123' }],
            ['grade_answer', { errorItemId: 'abc123', userAnswer: '42' }],
            ['record_practice_result', { errorItemId: 'abc123', result: 'correct' }],
        ];
        for (const [name, args] of readTools) {
            const response = await callTool(name, args);
            expect(response.result?.isError).toBe(true);
            expect(response.result?.content[0].text.toLowerCase()).toContain('not found');
        }
        expect(mocks.consumeAiQuota).not.toHaveBeenCalled();
    });

    it('list_tags 返回叶子知识点标签', async () => {
        await database.knowledgeTag.create({
            data: { name: '一元一次方程', subject: 'math', isSystem: false, userId: 'user-1', tagSet: 'default' },
        });
        const response = await callTool('list_tags', { subject: 'math' });
        const data = toolJson(response.result!) as { tags: { name: string }[] };
        expect(data.tags.map((tag) => tag.name)).toContain('一元一次方程');
    });

    it('get_question 找不到时返回工具错误', async () => {
        const response = await callTool('get_question', { id: 'missing-question' });
        expect(response.result?.isError).toBe(true);
        expect(response.result?.content[0].text).toContain('not found');
    });

    it('generate_variant → get_variant → grade_answer → record_practice_result 端到端', async () => {
        const itemId = await addErrorItem();
        mocks.generateSimilarQuestion.mockResolvedValue(aiQuestion());
        mocks.gradeAnswer.mockResolvedValue({ correct: true, reason: 'x=3 正确' });

        const generated = await callTool('generate_variant', { errorItemId: itemId, difficulty: 'easy' });
        expect(generated.result?.isError).toBeFalsy();
        const generatedData = toolJson(generated.result!) as {
            questionText: string;
            subject: string;
            difficulty: string;
            source: string;
            generatedAt: string;
            practiceQuestionId: string;
            saved: boolean;
        };
        expect(generatedData.questionText).toBe('求解 3x = 9');
        expect(generatedData.subject).toBe('数学');
        expect(generatedData.difficulty).toBe('easy');
        expect(generatedData.source).toBe('ai');
        expect(generatedData.saved).toBe(true);
        expect(generatedData.practiceQuestionId).toBeTruthy();
        expect(mocks.consumeAiQuota).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'practice');
        expect(mocks.generateSimilarQuestion).toHaveBeenCalledWith(
            '解方程 x+1=2', ['一元一次方程'], undefined, 'easy', '七年级上', null,
        );

        const variant = await callTool('get_variant', { errorItemId: itemId });
        const variantData = toolJson(variant.result!) as { practice: Record<string, unknown> | null };
        expect(variantData.practice).toEqual(expect.objectContaining({
            questionText: '求解 3x = 9',
            answerText: 'x = 3',
            subject: '数学',
            difficulty: 'easy',
            source: 'ai',
        }));
        expect(variantData.practice?.generatedAt).toBe(generatedData.generatedAt);

        const graded = await callTool('grade_answer', {
            practiceQuestionId: generatedData.practiceQuestionId,
            userAnswer: 'x=3',
            language: 'zh',
        });
        expect(graded.result?.isError).toBeFalsy();
        expect(toolJson(graded.result!)).toEqual({ correct: true, reason: 'x=3 正确' });
        expect(mocks.consumeAiQuota).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'grade');
        expect(mocks.gradeAnswer).toHaveBeenCalledWith({
            questionText: '求解 3x = 9',
            answerText: 'x = 3',
            analysis: '两边除以 3 得 x = 3',
            userAnswer: 'x=3',
            language: 'zh',
        });

        const recorded = await callTool('record_practice_result', {
            practiceQuestionId: generatedData.practiceQuestionId,
            result: 'correct',
            source: 'practice',
        });
        expect(recorded.result?.isError).toBeFalsy();
        const recordData = toolJson(recorded.result!) as {
            id: string;
            errorItemId: string;
            practiceQuestionId: string;
            result: string;
            source: string;
            isCorrect: boolean;
            questionText: string;
            difficulty: string;
        };
        expect(recordData).toEqual(expect.objectContaining({
            errorItemId: itemId,
            practiceQuestionId: generatedData.practiceQuestionId,
            result: 'correct',
            source: 'practice',
            isCorrect: true,
            questionText: '求解 3x = 9',
            difficulty: 'easy',
        }));
        const stored = await database.practiceRecord.findUnique({ where: { id: recordData.id } });
        expect(stored?.result).toBe('correct');
        expect(stored?.source).toBe('practice');
        expect(stored?.practiceQuestionId).toBe(generatedData.practiceQuestionId);
        expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith([itemId]);
    });

    it('record_practice_result 顺序复习做对直接标记为已掌握', async () => {
        const itemId = await addErrorItem('解方程 2x=4');
        const response = await callTool('record_practice_result', {
            errorItemId: itemId,
            result: 'correct',
            source: 'review',
        });
        expect(response.result?.isError).toBeFalsy();
        expect(toolJson(response.result!)).toEqual(expect.objectContaining({
            result: 'correct',
            source: 'review',
            isCorrect: true,
        }));

        const item = await database.errorItem.findUnique({ where: { id: itemId } });
        expect(item?.masteryProbability).toBe(1);
        expect(item?.masteryLevel).toBe(2);
        expect(item?.masterySource).toBe('rule');
        expect(mocks.scheduleMasteryEvaluation).not.toHaveBeenCalled();
    });

    it('get_variant 无生成结果时返回 practice: null', async () => {
        const itemId = await addErrorItem();
        const response = await callTool('get_variant', { errorItemId: itemId });
        expect(toolJson(response.result!)).toEqual({ practice: null });
    });

    it('generate_variant / get_variant / grade_answer / record_practice_result 接受 6 位短 ID', async () => {
        const itemId = await addErrorItem('解方程 2x=4');
        const stored = await database.errorItem.findUnique({ where: { id: itemId }, select: { shortId: true } });
        expect(stored?.shortId).toMatch(/^[1-9A-HJ-NP-Za-km-z]{6}$/);
        const shortId = stored!.shortId!;
        mocks.generateSimilarQuestion.mockResolvedValue(aiQuestion());
        mocks.gradeAnswer.mockResolvedValue({ correct: true, reason: 'x=2 正确' });

        const generated = await callTool('generate_variant', { errorItemId: shortId, difficulty: 'easy' });
        expect(generated.result?.isError).toBeFalsy();
        const generatedData = toolJson(generated.result!) as {
            questionText: string;
            practiceQuestionId: string;
            saved: boolean;
        };
        expect(generatedData.saved).toBe(true);
        const practiceQuestion = await database.practiceQuestion.findUnique({
            where: { id: generatedData.practiceQuestionId },
            select: { errorItemId: true },
        });
        expect(practiceQuestion?.errorItemId).toBe(itemId);

        const variant = await callTool('get_variant', { errorItemId: shortId });
        expect(toolJson(variant.result!)).toEqual(expect.objectContaining({
            practice: expect.objectContaining({ questionText: generatedData.questionText }),
        }));

        const graded = await callTool('grade_answer', { errorItemId: shortId, userAnswer: 'x=2' });
        expect(graded.result?.isError).toBeFalsy();
        expect(toolJson(graded.result!)).toEqual({ correct: true, reason: 'x=2 正确' });

        const recorded = await callTool('record_practice_result', { errorItemId: shortId, result: 'correct', source: 'review' });
        expect(recorded.result?.isError).toBeFalsy();
        const recordData = toolJson(recorded.result!) as { errorItemId: string; isCorrect: boolean };
        expect(recordData.errorItemId).toBe(itemId);
        expect(recordData.isCorrect).toBe(true);
        const item = await database.errorItem.findUnique({ where: { id: itemId } });
        expect(item?.masteryLevel).toBe(2);
    });

    it('generate_variant source=bank 从真题库选题，不消耗额度并写入历史题', async () => {
        const itemId = await addErrorItem();
        mocks.selectBankQuestion.mockResolvedValue({
            question: aiQuestion({
                questionText: '4 的后面一个数是几？',
                answerText: '5',
                analysis: '从 2 往后数。',
            }),
            bankId: 'bank-1',
            bankName: '小学数学题库',
            bankQuestionId: 'q1',
        });

        const response = await callTool('generate_variant', {
            errorItemId: itemId,
            source: 'bank',
            difficulty: 'medium',
        });
        expect(response.result?.isError).toBeFalsy();
        const data = toolJson(response.result!) as { source: string; saved: boolean; practiceQuestionId: string };
        expect(data.source).toBe('bank');
        expect(data.saved).toBe(true);
        expect(data.practiceQuestionId).toBeTruthy();
        expect(mocks.consumeAiQuota).not.toHaveBeenCalled();
        expect(mocks.generateSimilarQuestion).not.toHaveBeenCalled();
        expect(mocks.selectBankQuestion).toHaveBeenCalledWith(expect.objectContaining({
            tagNames: ['一元一次方程'],
            difficulty: 'medium',
            bankId: null,
        }));

        const stored = await database.practiceQuestion.findUnique({ where: { id: data.practiceQuestionId } });
        expect(stored?.source).toBe('bank');
        expect(stored?.questionText).toBe('4 的后面一个数是几？');
        const item = await database.errorItem.findUnique({ where: { id: itemId } });
        expect(JSON.parse(item?.lastPractice ?? '{}')).toEqual(expect.objectContaining({ source: 'bank' }));
    });

    it('generate_variant 额度拒绝返回含 code 的工具错误', async () => {
        const itemId = await addErrorItem();
        mocks.consumeAiQuota.mockResolvedValue(createErrorResponse('AI quota exhausted', 429, 'AI_QUOTA_INSUFFICIENT'));

        const response = await callTool('generate_variant', { errorItemId: itemId });
        expect(response.result?.isError).toBe(true);
        expect(response.result?.content[0].text).toContain('AI_QUOTA_INSUFFICIENT');
        expect(mocks.generateSimilarQuestion).not.toHaveBeenCalled();
        expect(mocks.consumeAiQuota).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'practice');
    });

    it('grade_answer 额度拒绝返回含 code 的工具错误', async () => {
        const itemId = await addErrorItem();
        mocks.generateSimilarQuestion.mockResolvedValue(aiQuestion());
        const generated = await callTool('generate_variant', { errorItemId: itemId });
        const generatedData = toolJson(generated.result!) as { practiceQuestionId: string };
        mocks.consumeAiQuota.mockResolvedValue(createErrorResponse('AI quota exhausted', 429, 'AI_QUOTA_INSUFFICIENT'));

        const response = await callTool('grade_answer', {
            practiceQuestionId: generatedData.practiceQuestionId,
            userAnswer: 'x=3',
        });
        expect(response.result?.isError).toBe(true);
        expect(response.result?.content[0].text).toContain('AI_QUOTA_INSUFFICIENT');
        expect(mocks.gradeAnswer).not.toHaveBeenCalled();
    });

    it('generate_variant 找不到错题或他人错题时返回工具错误', async () => {
        const missing = await callTool('generate_variant', { errorItemId: 'missing-item' });
        expect(missing.result?.isError).toBe(true);
        expect(missing.result?.content[0].text).toContain('not found');

        await database.user.create({
            data: { id: 'user-2', email: 'other@example.com', password: 'test-only' },
        });
        await database.errorItem.create({
            data: { id: 'other-item', userId: 'user-2', originalImageUrl: '', questionText: '他人错题' },
        });
        const other = await callTool('generate_variant', { errorItemId: 'other-item' });
        expect(other.result?.isError).toBe(true);
        expect(other.result?.content[0].text).toContain('not found');
        expect(mocks.consumeAiQuota).not.toHaveBeenCalled();
    });

    it('grade_answer 没有已存题目时返回工具错误', async () => {
        const itemId = await addErrorItem();
        const response = await callTool('grade_answer', { errorItemId: itemId, userAnswer: 'x=1' });
        expect(response.result?.isError).toBe(true);
        expect(response.result?.content[0].text).toContain('Practice question not found');
        expect(mocks.consumeAiQuota).not.toHaveBeenCalled();
    });

    it('create_exam → get_exam → record_exam_results 原题直出闭环', async () => {
        const itemId = await addErrorItem('计算 3+4');
        const created = await callTool('create_exam', {
            subjectIds: ['math'],
            mode: 'original',
            questionIds: [itemId],
            title: 'MCP 原题卷',
        });
        expect(created.result?.isError).toBeFalsy();
        const createdData = toolJson(created.result!) as {
            papers: { id: string; title: string; questionCount: number }[];
            requestedCount: number;
        };
        expect(createdData.requestedCount).toBe(1);
        expect(createdData.papers).toHaveLength(1);
        expect(createdData.papers[0]).toEqual(expect.objectContaining({ title: 'MCP 原题卷', questionCount: 1 }));
        expect(mocks.consumeAiQuota).not.toHaveBeenCalled();

        const detail = await callTool('get_exam', { id: createdData.papers[0].id });
        expect(detail.result?.isError).toBeFalsy();
        const detailData = toolJson(detail.result!) as {
            paper: { title: string; status: string };
            questions: { id: string; questionText: string; status: string }[];
            gradedCount: number;
            totalCount: number;
        };
        expect(detailData.paper.title).toBe('MCP 原题卷');
        expect(detailData.paper.status).toBe('ready');
        expect(detailData.totalCount).toBe(1);
        expect(detailData.gradedCount).toBe(0);
        expect(detailData.questions[0].questionText).toBe('计算 3+4');
        const questionId = detailData.questions[0].id;

        const recorded = await callTool('record_exam_results', {
            paperId: createdData.papers[0].id,
            results: [{ questionId, result: 'wrong' }],
        });
        expect(recorded.result?.isError).toBeFalsy();
        expect(toolJson(recorded.result!)).toEqual(expect.objectContaining({ affectedCount: 1 }));
        expect(mocks.scheduleMasteryEvaluation).toHaveBeenCalledWith([itemId]);
        const practice = await database.practiceRecord.findFirst({ where: { examQuestionId: questionId } });
        expect(practice?.result).toBe('wrong');
        expect(practice?.errorItemId).toBe(itemId);

        const after = await callTool('get_exam', { id: createdData.papers[0].id });
        const afterData = toolJson(after.result!) as { gradedCount: number; totalCount: number };
        expect(afterData.gradedCount).toBe(1);
        expect(afterData.totalCount).toBe(1);
    });

    it('create_exam 平行卷生成互不重复的 A/B 卷', async () => {
        await addErrorItem('题 A');
        await addErrorItem('题 B');
        const response = await callTool('create_exam', {
            subjectIds: ['math'],
            mode: 'original',
            count: 1,
            parallel: true,
        });
        expect(response.result?.isError).toBeFalsy();
        const data = toolJson(response.result!) as { papers: { id: string; questionCount: number }[]; warning?: string };
        expect(data.papers).toHaveLength(2);
        expect(data.papers[0].id).not.toBe(data.papers[1].id);
        expect(data.papers.every((paper) => paper.questionCount === 1)).toBe(true);
        expect(mocks.consumeAiQuota).not.toHaveBeenCalled();
    });

    it('create_exam 举一反三额度拒绝返回含 code 的工具错误', async () => {
        await addErrorItem();
        mocks.consumeAiQuota.mockResolvedValue(createErrorResponse('AI quota exhausted', 429, 'AI_QUOTA_INSUFFICIENT'));

        const response = await callTool('create_exam', {
            subjectIds: ['math'],
            mode: 'generate',
            difficulty: 'medium',
            count: 1,
        });
        expect(response.result?.isError).toBe(true);
        expect(response.result?.content[0].text).toContain('AI_QUOTA_INSUFFICIENT');
        expect(mocks.consumeAiQuota).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'exam');
    });

    it('list_review_candidates 按上次作答结果筛选到期错题', async () => {
        const wrongItem = await addErrorItem('到期错题');
        const correctItem = await addErrorItem('到期对题');
        const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
        await callTool('record_practice_result', {
            errorItemId: wrongItem,
            result: 'wrong',
            source: 'review',
            takenAt: threeDaysAgo,
        });
        await callTool('record_practice_result', {
            errorItemId: correctItem,
            result: 'correct',
            source: 'review',
            takenAt: threeDaysAgo,
        });

        const wrongOnly = await callTool('list_review_candidates', { lastResult: 'wrong' });
        const wrongData = toolJson(wrongOnly.result!) as { items: { id: string }[] };
        expect(wrongData.items.map((item) => item.id)).toContain(wrongItem);
        expect(wrongData.items.map((item) => item.id)).not.toContain(correctItem);

        const tagged = await callTool('list_review_candidates', { tag: '一元一次方程', lastResult: 'wrong' });
        const taggedData = toolJson(tagged.result!) as { items: { tags: { name: string }[] }[] };
        expect(taggedData.items.every((item) => item.tags.some((tag) => tag.name === '一元一次方程'))).toBe(true);
    });

    it('get_mastery_stats 返回掌握分布与薄弱知识点', async () => {
        await addErrorItem('统计用错题');
        const response = await callTool('get_mastery_stats', {
            notebookId: 'math',
            gradeSemester: '七年级上',
            range: 'all',
        });
        expect(response.result?.isError).toBeFalsy();
        const data = toolJson(response.result!) as {
            totals: { total: number; new: number; reviewing: number; mastered: number };
            gradeDistribution: { gradeSemester: string | null; count: number }[];
            weakTags: { tag: string }[];
        };
        expect(data.totals).toEqual(expect.objectContaining({ total: 1, new: 1, reviewing: 0, mastered: 0 }));
        expect(data.gradeDistribution).toEqual([expect.objectContaining({ gradeSemester: '七年级上', count: 1 })]);
        expect(data.weakTags.map((tag) => tag.tag)).toContain('一元一次方程');
    });

    it('未知工具返回 isError', async () => {
        const response = await callTool('unknown_tool');
        expect(response.result?.isError).toBe(true);
    });

    it('GET 无 SSE 流时返回 405', async () => {
        const response = await MCP_GET();
        expect(response.status).toBe(405);
        expect(response.headers.get('Allow')).toBe('POST');
    });

    it('analyze_question 识别文字并计入 reanswer 额度', async () => {
        mocks.reanswerQuestion.mockResolvedValue(reanswerResult());
        const response = await callTool('analyze_question', { questionText: '求解 3x=9', notebookId: 'math' });
        expect(response.result?.isError).toBeFalsy();
        const data = toolJson(response.result!) as { source: string; quotaKind: string; question: { answerText: string } };
        expect(data.source).toBe('text');
        expect(data.quotaKind).toBe('reanswer');
        expect(data.question.answerText).toBe('x = 3');
        expect(mocks.consumeAiQuota).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'reanswer');
    });

    it('analyze_question 识别图片并计入 analyze 额度', async () => {
        mocks.analyzeImage.mockResolvedValue(aiQuestion());
        const response = await callTool('analyze_question', { imageBase64: PNG_DATA_URI });
        const data = toolJson(response.result!) as { source: string; quotaKind: string; question: { questionText: string } };
        expect(data.source).toBe('image');
        expect(data.quotaKind).toBe('analyze');
        expect(data.question.questionText).toBe('求解 3x = 9');
        expect(mocks.consumeAiQuota).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'analyze');
    });

    it('reanswer_question 重新生成并保存答案与解析', async () => {
        const id = await addErrorItem();
        mocks.reanswerQuestion.mockResolvedValue(reanswerResult({ answerText: 'x = 2', analysis: '移项后 x=2' }));
        const response = await callTool('reanswer_question', { id });
        const data = toolJson(response.result!) as { errorItemId: string; answerText: string; saved: boolean };
        expect(data.errorItemId).toBe(id);
        expect(data.answerText).toBe('x = 2');
        expect(data.saved).toBe(true);
        const stored = await database.errorItem.findUnique({ where: { id } });
        expect(stored?.answerText).toBe('x = 2');
        expect(stored?.analysis).toBe('移项后 x=2');
    });

    it('retag_question 预览 AI 建议的知识点而不保存', async () => {
        await database.knowledgeTag.create({
            data: { id: 'grade-7', name: '七年级上', subject: 'math', isSystem: true, tagSet: 'default' },
        });
        await database.knowledgeTag.create({
            data: { id: 'tag-linear', name: '一元一次方程', subject: 'math', isSystem: true, tagSet: 'default', parentId: 'grade-7' },
        });
        const id = await addErrorItem();
        mocks.suggestKnowledgeTags.mockResolvedValue({ tags: ['一元一次方程'], difficultyStars: 4, questionType: 'calculation' });
        const response = await callTool('retag_question', { id, preview: true });
        const data = toolJson(response.result!) as { tags: string[]; difficultyStars: number; saved: boolean };
        expect(data.tags).toEqual(['一元一次方程']);
        expect(data.difficultyStars).toBe(4);
        expect(data.saved).toBe(false);
        expect(mocks.consumeAiQuota).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'retag');
    });

    it('redraw_figure 用原图重绘并保存 SVG 配图', async () => {
        const added = await callTool('add_question', {
            notebookId: 'math',
            questionText: '如图，求圆的面积',
            originalImageUrl: PNG_DATA_URI,
            gradeSemester: '七年级上',
        });
        const id = (toolJson(added.result!) as { question: { id: string } }).question.id;
        mocks.generateFigureSvg.mockResolvedValue({
            hasFigure: true,
            figureSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
            figureImage: null,
        });
        const response = await callTool('redraw_figure', { id });
        const data = toolJson(response.result!) as { hasFigure: boolean; figureSvg: string };
        expect(data.hasFigure).toBe(true);
        expect(data.figureSvg).toContain('<circle');
        const stored = await database.errorItem.findUnique({ where: { id } });
        expect(stored?.hasFigure).toBe(true);
        expect(stored?.figureSvg).toContain('<circle');
    });

    it('fix_latex 只修复有问题的字段并保存', async () => {
        const id = await addErrorItem('计算 $\\frac{1}{$');
        mocks.fixLatex.mockResolvedValue({ questionText: '计算 $\\frac{1}{2}$' });
        const response = await callTool('fix_latex', { id });
        const data = toolJson(response.result!) as { issuesBefore: number; fixedFields: string[] };
        expect(data.issuesBefore).toBeGreaterThan(0);
        expect(data.fixedFields).toContain('questionText');
        const stored = await database.errorItem.findUnique({ where: { id } });
        expect(stored?.questionText).toBe('计算 $\\frac{1}{2}$');
    });

    it('generate_svg_animation 生成并保存指定语言的动画', async () => {
        const id = await addErrorItem('动画题');
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>';
        mocks.generateSvgAnimation.mockResolvedValue(svg);
        const response = await callTool('generate_svg_animation', { id, language: 'en' });
        const data = toolJson(response.result!) as { language: string; svgAnimation: string };
        expect(data.language).toBe('en');
        expect(data.svgAnimation).toContain('<circle');
        const stored = await database.errorItem.findUnique({ where: { id } });
        expect(stored?.svgAnimationEn).toContain('<circle');
        expect(mocks.consumeAiQuota).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'animation');
    });

    it('analyze_geogebra 生成命令并写回错题', async () => {
        const id = await addErrorItem('在坐标系中作图');
        mocks.analyzeForGeogebra.mockResolvedValue({ suitable: true, commands: ['A=(1,2)', 'B=(3,4)'], description: '可演示' });
        const response = await callTool('analyze_geogebra', { id });
        const data = toolJson(response.result!) as { suitable: boolean; commands: string[]; errorItemId: string };
        expect(data.suitable).toBe(true);
        expect(data.commands).toEqual(['A=(1,2)', 'B=(3,4)']);
        expect(data.errorItemId).toBe(id);
        const stored = await database.errorItem.findUnique({ where: { id } });
        expect(stored?.geogebraCommands).toBe(JSON.stringify(['A=(1,2)', 'B=(3,4)']));
    });

    it('split_questions 按行号拆分文字题', async () => {
        mocks.splitQuestions.mockResolvedValue({
            questions: [{ label: '1', text: '第一题', material: null, answer: null, analysis: null, section: null, regions: [], hasFigure: false, flags: [] }],
            ignored: [],
            warnings: [],
        });
        const response = await callTool('split_questions', { text: '1. 第一题\n2. 第二题' });
        const data = toolJson(response.result!) as { source: string; result: { questions: { text: string }[] } };
        expect(data.source).toBe('text');
        expect(data.result.questions[0].text).toBe('第一题');
        expect(mocks.consumeAiQuota).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-1' }), 'split');
    });

    it('async 工具返回任务编号，get_background_task 轮询结果', async () => {
        const id = await addErrorItem();
        mocks.reanswerQuestion.mockResolvedValue(reanswerResult({ answerText: 'x = 9' }));
        const started = await callTool('reanswer_question', { id, async: true });
        const startData = toolJson(started.result!) as { taskId: string; status: string; kind: string };
        expect(startData.status).toBe('running');
        expect(startData.kind).toBe('reanswer');

        const task = await waitForBackgroundTask(startData.taskId);
        expect(task.status).toBe('succeeded');
        expect((task.result as { answerText: string }).answerText).toBe('x = 9');
        const stored = await database.errorItem.findUnique({ where: { id } });
        expect(stored?.answerText).toBe('x = 9');
    });

    it('get_background_task 找不到任务时返回工具错误', async () => {
        const response = await callTool('get_background_task', { id: 'missing-task' });
        expect(response.result?.isError).toBe(true);
        expect(response.result?.content[0].text).toContain('not found');
    });
});
