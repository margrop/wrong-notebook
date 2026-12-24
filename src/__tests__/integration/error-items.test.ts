/**
 * /api/error-items API 集成测试
 * 测试错题创建、获取、更新等接口
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { masteryStatusWhere } from '@/lib/mastery-status';

// Use vi.hoisted to ensure mocks are initialized before module imports
const mocks = vi.hoisted(() => ({
    mockPrismaUser: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
    },
    mockPrismaErrorItem: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(), // 用于去重检查
        findMany: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        count: vi.fn(),
    },
    mockPrismaKnowledgeTag: {
        findFirst: vi.fn(),
        create: vi.fn(),
    },
    mockPrismaSubject: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        upsert: vi.fn(),
    },
    mockPrismaNotebookShare: {
        findMany: vi.fn(),
    },
    mockPrismaPaperGroup: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
    },
    mockSession: {
        user: {
            email: 'user@example.com',
            name: 'Test User',
        },
        expires: '2025-12-31',
    },
}));

// Mock Prisma client
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.mockPrismaUser,
        errorItem: mocks.mockPrismaErrorItem,
        knowledgeTag: mocks.mockPrismaKnowledgeTag,
        subject: mocks.mockPrismaSubject,
        notebookShare: mocks.mockPrismaNotebookShare,
        paperGroup: mocks.mockPrismaPaperGroup,
        $transaction: vi.fn(async (callback: (client: unknown) => Promise<unknown>) => callback({
            user: mocks.mockPrismaUser,
            errorItem: mocks.mockPrismaErrorItem,
            knowledgeTag: mocks.mockPrismaKnowledgeTag,
            subject: mocks.mockPrismaSubject,
            paperGroup: mocks.mockPrismaPaperGroup,
        })),
    },
}));

// Mock next-auth
vi.mock('next-auth', () => ({
    getServerSession: vi.fn(() => Promise.resolve(mocks.mockSession)),
}));

vi.mock('@/lib/auth', () => ({
    authOptions: {},
}));

// Mock grade-calculator
vi.mock('@/lib/grade-calculator', () => ({
    calculateGrade: vi.fn(() => '初一，上期'),
}));

// Import after mocks
import { POST } from '@/app/api/error-items/route';
import { GET as GET_ITEM, PUT } from '@/app/api/error-items/[id]/route';
import { GET as GET_LIST } from '@/app/api/error-items/list/route';
import { PATCH as PATCH_NOTES } from '@/app/api/error-items/[id]/notes/route';
import { DELETE as DELETE_FIGURE_IMAGE, PUT as PUT_FIGURE_IMAGE } from '@/app/api/error-items/[id]/figure-image/route';
import { DELETE as DELETE_ITEM } from '@/app/api/error-items/[id]/delete/route';
import { getServerSession } from 'next-auth';
import { calculateGrade } from '@/lib/grade-calculator';
import { prisma } from '@/lib/prisma';

describe('/api/error-items', () => {
    const mockUser = {
        id: 'user-123',
        email: 'user@example.com',
        name: 'Test User',
        educationStage: 'junior_high',
        enrollmentYear: 2024,
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.mockPrismaUser.findUnique.mockResolvedValue(mockUser);
        // 流水号计数器自增后返回新编号
        mocks.mockPrismaUser.update.mockResolvedValue({ errorItemSeq: 1000 });
        vi.mocked(getServerSession).mockResolvedValue(mocks.mockSession);

        // Default: subject not found (handle null case)
        mocks.mockPrismaSubject.findUnique.mockResolvedValue(null);
        // 列表的共享范围：默认无自有错题本、无共享关系，只按 userId 过滤
        mocks.mockPrismaSubject.findMany.mockResolvedValue([]);
        mocks.mockPrismaNotebookShare.findMany.mockResolvedValue([]);
        mocks.mockPrismaSubject.findFirst.mockImplementation(async (args: { where?: { id?: string; userId?: string } }) =>
            args.where?.id && args.where.userId === mockUser.id ? { id: args.where.id } : null);

        // Default: paperGroup returns a mock group (used when resolving paperLevel)
        mocks.mockPrismaPaperGroup.findFirst.mockImplementation(async (args: { where?: { key?: string; id?: string } }) => {
            if (args?.where?.key === 'a') return { id: 'group-a', name: 'A卷', key: 'a', isActive: true };
            if (args?.where?.key === 'b') return { id: 'group-b', name: 'B卷', key: 'b', isActive: true };
            if (args?.where?.id) return { id: args.where.id, name: 'Custom', key: null, isActive: true };
            return null;
        });
        mocks.mockPrismaPaperGroup.findMany.mockResolvedValue([]);
        mocks.mockPrismaPaperGroup.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
            id: `group-${Date.now()}`,
            ...args.data,
        }));

        // Default: knowledgeTag returns a mock tag (used when finding existing tags)
        mocks.mockPrismaKnowledgeTag.findFirst.mockImplementation(async (args: { where?: { name?: string } }) => {
            // Return a mock tag based on the search name
            const name = args?.where?.name;
            if (name) {
                return { id: `tag-${name}`, name, subject: 'math', isSystem: false };
            }
            return null;
        });

        // Default: create returns the created tag
        mocks.mockPrismaKnowledgeTag.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({
            id: `tag-new-${Date.now()}`,
            ...args.data,
        }));

        // Default: errorItem.findFirst returns null (no duplicate found)
        mocks.mockPrismaErrorItem.findFirst.mockResolvedValue(null);
        mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);
    });

    describe('POST /api/error-items (短 ID 与自动匹配错题本)', () => {
        const baseData = {
            questionText: '求解 x + 2 = 5',
            answerText: 'x = 3',
            analysis: '移项',
            knowledgePoints: [],
            originalImageUrl: '',
        };

        const post = (body: object) => POST(new Request('http://localhost/api/error-items', {
            method: 'POST',
            body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json' },
        }));

        it('字段缺失的数据库返回迁移建议的错误码，不向前端泄漏 SQL 和路径', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(null);
            mocks.mockPrismaErrorItem.create.mockRejectedValueOnce(Object.assign(new Error('SELECT private_column FROM /private/database.db'), { code: 'P2022' }));
            const response = await post(baseData);
            expect(response.status).toBe(500);
            expect(await response.json()).toEqual({
                message: 'QUESTION_SAVE_SCHEMA_MISMATCH', code: 'DATABASE_ERROR', details: { databaseCode: 'P2022' },
            });
        });

        it('非法 JSON 返回明确的请求校验失败', async () => {
            const response = await POST(new Request('http://localhost/api/error-items', { method: 'POST', body: '{' }));
            expect(response.status).toBe(400);
            expect(await response.json()).toEqual({ message: 'QUESTION_SAVE_INVALID_JSON', code: 'VALIDATION_ERROR' });
            expect(mocks.mockPrismaErrorItem.create).not.toHaveBeenCalled();
        });

        it('创建时应生成 6 位 base58 短 ID', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(null);
            mocks.mockPrismaErrorItem.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({ id: 'e1', ...args.data }));

            const response = await post(baseData);
            const data = await response.json();

            expect(response.status).toBe(201);
            expect(data.shortId).toMatch(/^[1-9A-HJ-NP-Za-km-z]{6}$/);
        });

        it('创建时在同一事务内按用户计数器分配流水号', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(null);
            mocks.mockPrismaUser.update.mockResolvedValue({ errorItemSeq: 1007 });
            mocks.mockPrismaErrorItem.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({ id: 'e1', ...args.data }));

            const response = await post(baseData);
            const data = await response.json();

            expect(response.status).toBe(201);
            expect(data.seqNo).toBe(1007);
            expect(mocks.mockPrismaUser.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { id: 'user-123' },
                data: { errorItemSeq: { increment: 1 } },
            }));
        });

        it('未指定错题本时按学科名包含匹配已有错题本', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(null);
            mocks.mockPrismaSubject.findMany.mockResolvedValue([{ id: 'nb-math', name: '初二数学' }]);
            mocks.mockPrismaErrorItem.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({ id: 'e1', ...args.data }));

            await post({ ...baseData, subjectName: '数学' });

            expect(mocks.mockPrismaSubject.upsert).not.toHaveBeenCalled();
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.subjectId).toBe('nb-math');
        });

        it('没有匹配的错题本时新建同名错题本', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(null);
            mocks.mockPrismaSubject.findMany.mockResolvedValue([{ id: 'nb-math', name: '数学' }]);
            mocks.mockPrismaSubject.upsert.mockResolvedValue({ id: 'nb-physics', name: '物理' });
            mocks.mockPrismaErrorItem.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({ id: 'e1', ...args.data }));

            await post({ ...baseData, subjectName: '物理' });

            expect(mocks.mockPrismaSubject.upsert).toHaveBeenCalledWith(expect.objectContaining({
                // 新错题本学段取用户的教育阶段，学科由名称推断
                create: { name: '物理', userId: 'user-123', stage: 'junior_high', subjectKey: 'physics' },
            }));
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.subjectId).toBe('nb-physics');
        });

        it('指定错题本时忽略学科名', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(null);
            mocks.mockPrismaSubject.findUnique.mockResolvedValue({ id: 'nb-chosen', userId: mockUser.id, shares: [] });
            mocks.mockPrismaErrorItem.create.mockImplementation(async (args: { data: Record<string, unknown> }) => ({ id: 'e1', ...args.data }));

            await post({ ...baseData, subjectId: 'nb-chosen', subjectName: '物理' });

            expect(mocks.mockPrismaSubject.findMany).not.toHaveBeenCalled();
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.subjectId).toBe('nb-chosen');
        });
    });

    describe('GET /api/error-items/list 短 ID 搜索', () => {
        it('查询词为短 ID 时同时按短 ID 精确匹配', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);

            await GET_LIST(new Request('http://localhost/api/error-items/list?query=aB3xYz'));

            const where = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0].where;
            expect(where.AND[0].OR).toContainEqual({ shortId: 'aB3xYz' });
        });

        it('查询词为流水号（#1000 或 1000）时按流水号精确匹配', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);

            for (const query of ['#1000', '1000']) {
                mocks.mockPrismaErrorItem.findMany.mockClear();
                await GET_LIST(new Request('http://localhost/api/error-items/list?query=' + encodeURIComponent(query)));
                const where = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0].where;
                expect(where.AND[0].OR).toContainEqual({ seqNo: 1000 });
            }
        });

        it('普通查询词不按短 ID 匹配', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);

            await GET_LIST(new Request('http://localhost/api/error-items/list?query=' + encodeURIComponent('勾股定理')));

            const where = mocks.mockPrismaErrorItem.findMany.mock.calls[0][0].where;
            expect(where.AND[0].OR.some((condition: object) => 'shortId' in condition)).toBe(false);
        });
    });

    describe('POST /api/error-items (创建错题)', () => {
        it.each([undefined, 10, 65, 100, 200])('创建错题保留配图比例 %s，缺省为 100%%', async (figureScale) => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'new-item', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST', body: JSON.stringify({ questionText: '新题', figureScale }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.figureScale).toBe(figureScale ?? 100);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.figureAlign).toBe('center');
        });

        it.each(['left', 'center', 'right'] as const)('创建错题保留配图位置 %s', async (figureAlign) => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'new-item', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST', body: JSON.stringify({ questionText: '新题', figureAlign }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.figureAlign).toBe(figureAlign);
        });

        it.each([null, 0, 9, 201, 50.5, '80', true])('创建时拒绝非法配图比例 %s', async (figureScale) => {
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST', body: JSON.stringify({ questionText: '新题', figureScale }),
            }));
            expect(response.status).toBe(400);
            expect(mocks.mockPrismaErrorItem.create).not.toHaveBeenCalled();
        });

        it.each([null, '', 'top', 100])('创建时拒绝非法配图位置 %s', async (figureAlign) => {
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST', body: JSON.stringify({ questionText: '新题', figureAlign }),
            }));
            expect(response.status).toBe(400);
            expect(mocks.mockPrismaErrorItem.create).not.toHaveBeenCalled();
        });

        it.each([[1, 'group-a'], [2, 'group-a'], [3, 'group-a'], [4, 'group-b'], [5, 'group-b']] as const)('%i 星的新题保存默认 %s 分组', async (difficultyStars, paperLevel) => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'new-item', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST', body: JSON.stringify({ questionText: '新题', difficultyStars }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.paperLevel).toBe(paperLevel);
        });

        it.each(['group-a', 'group-b', 'group-other'])('创建时优先保留手工指定的 %s 分组', async (paperLevel) => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'new-item', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST', body: JSON.stringify({ questionText: '新题', difficultyStars: paperLevel === 'group-b' ? 2 : 5, paperLevel }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.paperLevel).toBe(paperLevel);
        });

        it('接受迁移生成的 32 位卷别分组 id', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'new-item', userId: 'user-123' });
            const legacyGroupId = '98af77b108b49481cd45b59bba221813';
            mocks.mockPrismaPaperGroup.findFirst.mockImplementation(async (args: { where?: { id?: string } }) => {
                if (args?.where?.id === legacyGroupId) return { id: legacyGroupId };
                return null;
            });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST', body: JSON.stringify({ questionText: '新题', difficultyStars: 2, paperLevel: legacyGroupId }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.paperLevel).toBe(legacyGroupId);
        });
        it('保存识别给出的小问结构，整题题干与答案仍保留', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'new-item', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({
                    questionText: '（1）求 x；（2）求 y。',
                    answerText: '（1）x=1；（2）y=2。',
                    subQuestions: [
                        { index: 1, stem: '求 x', answer: 'x=1' },
                        { index: 2, stem: '求 y', answer: 'y=2' },
                    ],
                }),
            }));
            expect(response.status).toBe(201);
            const data = mocks.mockPrismaErrorItem.create.mock.calls[0][0].data;
            expect(data.questionText).toBe('（1）求 x；（2）求 y。');
            expect(data.answerText).toBe('（1）x=1；（2）y=2。');
            expect(data.subQuestions).toBe(JSON.stringify([
                { index: 1, stem: '求 x', answer: 'x=1' },
                { index: 2, stem: '求 y', answer: 'y=2' },
            ]));
        });

        it('未提供结构化小问时按题干编号自动拆分', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'new-item', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '（1）求 x；\n（2）求 y。', answerText: '' }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.subQuestions).toBe(JSON.stringify([
                { index: 1, stem: '求 x；', answer: '' },
                { index: 2, stem: '求 y。', answer: '' },
            ]));
        });

        it('单问题目不写小问字段，旧行为不变', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'new-item', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '求函数最小值。', answerText: '0' }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.subQuestions).toBeNull();
        });

        it('应该成功创建错题', async () => {
            const errorItemData = {
                questionText: '求解 x + 2 = 5',
                answerText: 'x = 3',
                analysis: '移项得 x = 5 - 2 = 3',
                knowledgePoints: ['一元一次方程', '移项'],
                originalImageUrl: 'data:image/png;base64,QUJD',
            };

            const createdItem = {
                id: 'error-item-1',
                ...errorItemData,
                userId: 'user-123',
                masteryLevel: 0,
                createdAt: new Date(),
            };
            mocks.mockPrismaErrorItem.create.mockResolvedValue(createdItem);

            const request = new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify(errorItemData),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await POST(request);
            const data = await response.json();

            expect(response.status).toBe(201);
            expect(data.id).toBe('error-item-1');
            expect(data.questionText).toBe('求解 x + 2 = 5');
        });

        it('保存 AI 识别的难度星级，越界时拒绝创建', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'error-item-1', userId: 'user-123', difficultyStars: 4 });
            const body = { questionText: '鸡兔同笼', answerText: '6', analysis: '假设法', originalImageUrl: '' };

            const ok = await POST(new Request('http://localhost/api/error-items', { method: 'POST', body: JSON.stringify({ ...body, difficultyStars: 4 }) }));
            expect(ok.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.difficultyStars).toBe(4);

            for (const difficultyStars of [0, 6, 2.5, '3']) {
                const bad = await POST(new Request('http://localhost/api/error-items', { method: 'POST', body: JSON.stringify({ ...body, difficultyStars }) }));
                expect(bad.status).toBe(400);
            }
            expect(mocks.mockPrismaErrorItem.create).toHaveBeenCalledTimes(1);
        });

        it('保存配图前净化 SVG；有有效配图时标记为有配图', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });
            const figureSvg = '<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(1)</script><rect width="5" height="5"/></svg>';

            await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '如图', answerText: '答', analysis: '析', originalImageUrl: '', figureSvg }),
            }));

            const data = mocks.mockPrismaErrorItem.create.mock.calls[0][0].data;
            expect(data.hasFigure).toBe(true);
            expect(data.figureSvg).toContain('<rect');
            expect(data.figureSvg).not.toMatch(/script|onload/);
        });

        it('无效 SVG 丢弃，未提供配图时 hasFigure 为 false', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });

            await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '题', answerText: '答', analysis: '析', originalImageUrl: '', figureSvg: '<div>not svg</div>' }),
            }));
            await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '题2', answerText: '答', analysis: '析', originalImageUrl: '' }),
            }));

            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data).toMatchObject({ hasFigure: false, figureSvg: null });
            expect(mocks.mockPrismaErrorItem.create.mock.calls[1][0].data).toMatchObject({ hasFigure: false, figureSvg: null });
        });

        it.each(['single_choice', 'solution', 'calculation', 'reading'])('创建时保留标准题型 key %s', async (questionType) => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '新题', questionType }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.questionType).toBe(questionType);
        });

        it('创建时把中文题型别名规范化为标准 key', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '新题', questionType: '填空题' }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.questionType).toBe('fill_blank');
        });

        it('创建时未提供题型或无法识别时存 null', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });
            await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '新题' }),
            }));
            await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '新题', questionType: '未知题型' }),
            }));
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.questionType).toBeNull();
            expect(mocks.mockPrismaErrorItem.create.mock.calls[1][0].data.questionType).toBeNull();
        });
        it('创建时保存错题来源', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });
            const response = await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '新题', source: '期中数学试卷' }),
            }));
            expect(response.status).toBe(201);
            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.source).toBe('期中数学试卷');
        });

        it('未提供难度星级时保存为空', async () => {
            mocks.mockPrismaErrorItem.create.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });

            await POST(new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({ questionText: '题目', answerText: '答', analysis: '析', originalImageUrl: '' }),
            }));

            expect(mocks.mockPrismaErrorItem.create.mock.calls[0][0].data.difficultyStars).toBeNull();
        });



        it('应该成功创建错题并关联到科目', async () => {
            const errorItemData = {
                questionText: '计算 1 + 1',
                answerText: '2',
                analysis: '简单加法',
                knowledgePoints: ['加法'],
                originalImageUrl: 'data:image/png;base64,QUJD',
                subjectId: 'subject-math-id',
            };

            const createdItem = {
                id: 'error-item-2',
                ...errorItemData,
                userId: 'user-123',
                masteryLevel: 0,
            };
            mocks.mockPrismaSubject.findUnique.mockResolvedValue({ id: 'subject-math-id', userId: mockUser.id, shares: [] });
            mocks.mockPrismaErrorItem.create.mockResolvedValue(createdItem);

            const request = new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify(errorItemData),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await POST(request);
            const data = await response.json();

            expect(response.status).toBe(201);
            expect(data.subjectId).toBe('subject-math-id');
        });

        it('应该成功创建错题并设置年级学期', async () => {
            const errorItemData = {
                questionText: '求解方程',
                answerText: 'x = 5',
                analysis: '解析',
                knowledgePoints: ['方程'],
                originalImageUrl: 'data:image/png;base64,QUJD',
                gradeSemester: '初一上期',
                paperLevel: 'group-a',
            };

            const createdItem = {
                id: 'error-item-3',
                ...errorItemData,
                userId: 'user-123',
                masteryLevel: 0,
            };
            mocks.mockPrismaErrorItem.create.mockResolvedValue(createdItem);

            const request = new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify(errorItemData),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await POST(request);
            const data = await response.json();

            expect(response.status).toBe(201);
            expect(data.gradeSemester).toBe('初一上期');
            expect(data.paperLevel).toBe('group-a');
        });

        it('应该拒绝未登录用户创建错题', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue(null);
            mocks.mockPrismaUser.findFirst.mockResolvedValue(null);

            const request = new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify({
                    questionText: 'test',
                    originalImageUrl: 'test',
                }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await POST(request);
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBeDefined(); // 可能返回不同的消息
        });

        it('应该自动计算年级学期（如果未提供）', async () => {
            const errorItemData = {
                questionText: '题目',
                answerText: '答案',
                analysis: '解析',
                knowledgePoints: ['知识点'],
                originalImageUrl: 'data:image/png;base64,QUJD',
                // 不提供 gradeSemester，应该自动计算
            };

            mocks.mockPrismaErrorItem.create.mockResolvedValue({
                id: 'error-item-4',
                ...errorItemData,
                userId: 'user-123',
                gradeSemester: '初一，上期',
                masteryLevel: 0,
            });

            const request = new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify(errorItemData),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await POST(request);

            expect(response.status).toBe(201);
            // 验证 create 被调用时包含了计算后的 gradeSemester
            expect(mocks.mockPrismaErrorItem.create).toHaveBeenCalled();
            // 年级学期按中文保存，与识别、重新标注时一致
            expect(calculateGrade).toHaveBeenCalledWith('junior_high', 2024, expect.any(Date), 'zh', expect.any(String));
        });

        it('应该正确处理字符串格式的知识点', async () => {
            const errorItemData = {
                questionText: '题目',
                answerText: '答案',
                analysis: '解析',
                knowledgePoints: '一元一次方程, 移项',
                originalImageUrl: 'data:image/png;base64,QUJD',
            };

            mocks.mockPrismaErrorItem.create.mockResolvedValue({
                id: 'error-item-5',
                ...errorItemData,
                userId: 'user-123',
                masteryLevel: 0,
            });

            const request = new Request('http://localhost/api/error-items', {
                method: 'POST',
                body: JSON.stringify(errorItemData),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await POST(request);

            expect(response.status).toBe(201);
        });
    });

    describe('GET /api/error-items/[id] (获取单个错题)', () => {
        it('应该返回错题详情', async () => {
            const errorItem = {
                id: 'error-item-1',
                userId: 'user-123',
                questionText: '求解 x + 2 = 5',
                answerText: 'x = 3',
                analysis: '移项得 x = 5 - 2 = 3',
                knowledgePoints: '["一元一次方程", "移项"]',
                originalImageUrl: 'data:image/png;base64,QUJD',
                masteryLevel: 0,
                subject: { id: 'math', name: '数学' },
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(errorItem);

            const request = new Request('http://localhost/api/error-items/error-item-1');
            const response = await GET_ITEM(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.questionText).toBe('求解 x + 2 = 5');
            expect(data.subject.name).toBe('数学');
        });

        it('应该返回 404 当错题不存在', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(null);

            const request = new Request('http://localhost/api/error-items/not-exist');
            const response = await GET_ITEM(request, { params: Promise.resolve({ id: 'not-exist' }) });
            const data = await response.json();

            expect(response.status).toBe(404);
            expect(data.message).toBe('Item not found');
        });

        it('应该拒绝访问其他用户的错题', async () => {
            const errorItem = {
                id: 'error-item-1',
                userId: 'other-user-id', // 不同的用户
                questionText: '其他人的错题',
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(errorItem);

            const request = new Request('http://localhost/api/error-items/error-item-1');
            const response = await GET_ITEM(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(403);
            expect(data.message).toContain('Not authorized');
        });
    });

    describe('PUT /api/error-items/[id] (更新错题)', () => {
        it.each([10, 65, 100, 200])('可保存配图比例 %s%%', async (figureScale) => {
            const item = { id: 'e1', userId: 'user-123', figureScale: 100 };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(item);
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ ...item, figureScale });
            const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT', body: JSON.stringify({ figureScale }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(200);
            expect((await response.json()).figureScale).toBe(figureScale);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data).toEqual({ figureScale });
        });

        it.each([null, 0, 9, 201, 50.5, '80', true])('更新时拒绝非法配图比例 %s', async (figureScale) => {
            const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT', body: JSON.stringify({ figureScale }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(400);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it.each(['left', 'center', 'right'] as const)('可保存配图显示位置 %s', async (figureAlign) => {
            const item = { id: 'e1', userId: 'user-123', figureScale: 100, figureAlign: 'center' };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(item);
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ ...item, figureAlign });
            const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT', body: JSON.stringify({ figureAlign }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(200);
            expect((await response.json()).figureAlign).toBe(figureAlign);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data).toEqual({ figureAlign });
        });

        it.each([null, '', 'bottom', 100, false])('更新时拒绝非法配图显示位置 %s', async (figureAlign) => {
            const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT', body: JSON.stringify({ figureAlign }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(400);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it('拒绝修改其他用户题目的配图比例', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ id: 'e1', userId: 'other-user' });
            const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT', body: JSON.stringify({ figureScale: 50 }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(403);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it('未设置卷别的题目补评为 4 星时默认归 B 卷分组', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ id: 'e1', userId: 'user-123', paperLevel: null });
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ id: 'e1' });
            const response = await PUT(new Request('http://localhost/api/error-items/e1', { method: 'PUT', body: JSON.stringify({ difficultyStars: 4 }) }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data).toMatchObject({ difficultyStars: 4, paperLevel: 'group-b' });
        });

        it.each(['group-a', 'group-b', 'group-other'])('补评星级时保留已有 %s 分组', async (paperLevel) => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ id: 'e1', userId: 'user-123', paperLevel });
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ id: 'e1' });
            await PUT(new Request('http://localhost/api/error-items/e1', { method: 'PUT', body: JSON.stringify({ difficultyStars: paperLevel === 'group-b' ? 2 : 5 }) }), { params: Promise.resolve({ id: 'e1' }) });
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data).not.toHaveProperty('paperLevel');
        });
        it('人工修正小问边界与内容时规范化后写入', async () => {
            const item = { id: 'e1', userId: 'user-123', subQuestions: null };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(item);
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ id: 'e1' });
            const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT',
                body: JSON.stringify({
                    subQuestions: [
                        { index: 2, stem: ' 第二问 ', answer: '2' },
                        { index: 1, stem: '第一问', answer: '' },
                    ],
                }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data).toEqual({
                subQuestions: JSON.stringify([
                    { index: 1, stem: '第二问', answer: '2' },
                    { index: 2, stem: '第一问', answer: '' },
                ]),
            });
        });

        it('小问为空数组或 null 时恢复为整题展示', async () => {
            const item = { id: 'e1', userId: 'user-123' };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(item);
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ id: 'e1' });
            await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT', body: JSON.stringify({ subQuestions: [] }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT', body: JSON.stringify({ subQuestions: null }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(mocks.mockPrismaErrorItem.update.mock.calls.map(([args]) => args.data.subQuestions)).toEqual([null, null]);
        });

        it('小问题干为空或超过 10 问时拒绝更新', async () => {
            const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT',
                body: JSON.stringify({ subQuestions: [{ index: 1, stem: '', answer: '' }] }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(400);
            const tooMany = Array.from({ length: 11 }, (_, position) => ({ index: position + 1, stem: `问${position + 1}`, answer: '' }));
            const second = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT', body: JSON.stringify({ subQuestions: tooMany }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(second.status).toBe(400);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it('只保存错因分析时沿用原作答状态', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ id: 'e1', userId: 'user-123', wrongAnswerText: null, mistakeAnalysis: null, mistakeStatus: 'not_attempted' });
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ id: 'e1' });
            await PUT(new Request('http://localhost/api/error-items/e1', { method: 'PUT', body: JSON.stringify({ mistakeAnalysis: '概念不清' }) }), { params: Promise.resolve({ id: 'e1' }) });
            const data = mocks.mockPrismaErrorItem.update.mock.calls[0][0].data;
            expect(data).toMatchObject({ mistakeAnalysis: '概念不清', mistakeStatus: 'not_attempted' });
            expect(data).not.toHaveProperty('wrongAnswerText');
        });

        it('应该成功更新知识点', async () => {
            const existingItem = {
                id: 'error-item-1',
                userId: 'user-123',
                knowledgePoints: '["旧知识点"]',
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(existingItem);
            mocks.mockPrismaErrorItem.update.mockResolvedValue({
                ...existingItem,
                knowledgePoints: '["新知识点1", "新知识点2"]',
            });

            const request = new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ knowledgePoints: '["新知识点1", "新知识点2"]' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PUT(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.knowledgePoints).toContain('新知识点1');
        });

        it('知识点超过 50 个、非法 JSON 或正文超长时返回 400', async () => {
            const existingItem = { id: 'error-item-1', userId: 'user-123' };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(existingItem);

            const tooMany = await PUT(new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ knowledgePoints: Array.from({ length: 51 }, (_, index) => `标签${index}`) }),
                headers: { 'Content-Type': 'application/json' },
            }), { params: Promise.resolve({ id: 'error-item-1' }) });
            expect(tooMany.status).toBe(400);

            const invalidJson = await PUT(new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ knowledgePoints: 'not-json' }),
                headers: { 'Content-Type': 'application/json' },
            }), { params: Promise.resolve({ id: 'error-item-1' }) });
            expect(invalidJson.status).toBe(400);

            const longText = await PUT(new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ questionText: 'x'.repeat(20_001) }),
                headers: { 'Content-Type': 'application/json' },
            }), { params: Promise.resolve({ id: 'error-item-1' }) });
            expect(longText.status).toBe(400);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it('应该成功更新年级学期', async () => {
            const existingItem = {
                id: 'error-item-1',
                userId: 'user-123',
                gradeSemester: '初一上期',
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(existingItem);
            mocks.mockPrismaErrorItem.update.mockResolvedValue({
                ...existingItem,
                gradeSemester: '初二下期',
            });

            const request = new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ gradeSemester: '初二下期' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PUT(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.gradeSemester).toBe('初二下期');
        });

        it('应该成功更新试卷等级', async () => {
            const existingItem = {
                id: 'error-item-1',
                userId: 'user-123',
                paperLevel: 'group-a',
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(existingItem);
            mocks.mockPrismaErrorItem.update.mockResolvedValue({
                ...existingItem,
                paperLevel: 'group-b',
            });

            const request = new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ paperLevel: 'group-b' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PUT(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.paperLevel).toBe('group-b');
        });
        it('可以设置和清空错题来源', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ id: 'error-item-1', userId: 'user-123', source: null });
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });
            const put = (source: unknown) => PUT(new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT', body: JSON.stringify({ source }), headers: { 'Content-Type': 'application/json' },
            }), { params: Promise.resolve({ id: 'error-item-1' }) });

            expect((await put('期中数学试卷')).status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data.source).toBe('期中数学试卷');
            expect((await put(null)).status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[1][0].data.source).toBeNull();
        });

        it('可以手动修改和清除难度星级，非法值返回 400', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ id: 'error-item-1', userId: 'user-123', difficultyStars: 2 });
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });
            const put = (difficultyStars: unknown) => PUT(new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ difficultyStars }),
            }), { params: Promise.resolve({ id: 'error-item-1' }) });

            expect((await put(5)).status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data.difficultyStars).toBe(5);
            expect((await put(null)).status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[1][0].data.difficultyStars).toBeNull();
            for (const value of [0, 6, 1.5, '4']) {
                expect((await put(value)).status).toBe(400);
            }
            expect(mocks.mockPrismaErrorItem.update).toHaveBeenCalledTimes(2);
        });

        it('可以修改和清空题型，无法识别的题型返回 400', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ id: 'error-item-1', userId: 'user-123', questionType: null });
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ id: 'error-item-1', userId: 'user-123' });
            const put = (questionType: unknown) => PUT(new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ questionType }),
            }), { params: Promise.resolve({ id: 'error-item-1' }) });

            expect((await put('single_choice')).status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data.questionType).toBe('single_choice');
            // 中文别名也可识别
            expect((await put('填空题')).status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[1][0].data.questionType).toBe('fill_blank');
            expect((await put(null)).status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[2][0].data.questionType).toBeNull();
            // 空串与 null 一样表示清除
            expect((await put('')).status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[3][0].data.questionType).toBeNull();
            for (const value of ['unknown_type', 123, {}]) {
                expect((await put(value)).status).toBe(400);
            }
            expect(mocks.mockPrismaErrorItem.update).toHaveBeenCalledTimes(4);
        });

        it('GeoGebra 命令超长时返回 400', async () => {
            const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT', body: JSON.stringify({ geogebraCommands: 'x'.repeat(50_001) }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(400);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it('字段类型非法时返回 400', async () => {
            for (const body of [
                { questionText: 123 },
                { answerText: true },
                { gradeSemester: {} },
                { paperLevel: 42 },
                { subjectId: ['a'] },
                { geogebraCommands: 123 },
                { wrongAnswerText: false },
                { mistakeAnalysis: {} },
                { mistakeStatus: 1 },
            ]) {
                const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                    method: 'PUT', body: JSON.stringify(body),
                }), { params: Promise.resolve({ id: 'e1' }) });
                expect(response.status).toBe(400);
                expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
            }
        });

        it('前端提交的可空字段为 null 时不被参数校验拒绝', async () => {
            for (const body of [
                { wrongAnswerText: null, mistakeAnalysis: null, mistakeStatus: null },
                { gradeSemester: null, geogebraCommands: null },
            ]) {
                const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                    method: 'PUT', body: JSON.stringify(body),
                }), { params: Promise.resolve({ id: 'e1' }) });
                expect(response.status).not.toBe(400);
            }
        });

        it('事务内复核 expectedUpdatedAt：事务外校验后被并发更新覆盖时返回 409', async () => {
            const staleUpdatedAt = new Date('2026-01-01T00:00:00.000Z');
            const freshUpdatedAt = new Date('2026-01-01T00:00:01.000Z');
            const existingItem = { id: 'e1', userId: 'user-123', updatedAt: staleUpdatedAt };
            // 事务外预检返回旧版本；角色查询读取归属；事务内复核读到并发提交后的版本
            mocks.mockPrismaErrorItem.findUnique
                .mockResolvedValueOnce(existingItem)
                .mockResolvedValueOnce({ userId: 'user-123', subjectId: null })
                .mockResolvedValueOnce({ updatedAt: freshUpdatedAt });

            const response = await PUT(new Request('http://localhost/api/error-items/e1', {
                method: 'PUT',
                body: JSON.stringify({ questionText: '并发编辑后的正文', expectedUpdatedAt: staleUpdatedAt.toISOString() }),
            }), { params: Promise.resolve({ id: 'e1' }) });

            expect(response.status).toBe(409);
            expect((await response.json()).message).toBe('ITEM_UPDATED_BY_OTHER');
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it('应该拒绝更新其他用户的错题', async () => {
            const existingItem = {
                id: 'error-item-1',
                userId: 'other-user-id', // 不同的用户
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(existingItem);

            const request = new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ knowledgePoints: '["test"]' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PUT(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(403);
            expect(data.message).toContain('Not authorized');
        });

        it('应该返回 404 当错题不存在', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(null);

            const request = new Request('http://localhost/api/error-items/not-exist', {
                method: 'PUT',
                body: JSON.stringify({ knowledgePoints: '["test"]' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PUT(request, { params: Promise.resolve({ id: 'not-exist' }) });
            const data = await response.json();

            expect(response.status).toBe(404);
            expect(data.message).toBe('Item not found');
        });

        it('更新错题时标签创建后、错题更新失败，事务回滚并返回错误', async () => {
            const existingItem = {
                id: 'error-item-1',
                userId: 'user-123',
                knowledgePoints: '["旧知识点"]',
                subject: { id: 'sub-1', name: '数学', tagSet: 'default', stage: 'junior_high', subjectKey: 'math' },
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(existingItem);
            mocks.mockPrismaKnowledgeTag.findFirst.mockResolvedValue(null);
            mocks.mockPrismaKnowledgeTag.create.mockResolvedValue({ id: 'tag-new-1', name: '新知识点' });
            mocks.mockPrismaErrorItem.update.mockRejectedValue(new Error('Database error'));

            const request = new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ knowledgePoints: '["新知识点"]' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PUT(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(500);
            expect(data.message).toBe('Failed to update error item');
            // 验证使用了 $transaction
            expect(prisma.$transaction).toHaveBeenCalled();
        });

        it('更新错题时旧错题本没有 subjectKey 则按名称推断学科', async () => {
            // 错题本名称是「数学」，subjectKey 为 null（旧错题本），应推断为 math
            const existingItem = {
                id: 'error-item-1',
                userId: 'user-123',
                knowledgePoints: '["旧知识点"]',
                subject: { id: 'sub-1', name: '数学', tagSet: 'default', stage: 'junior_high', subjectKey: null },
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(existingItem);
            mocks.mockPrismaKnowledgeTag.findFirst.mockResolvedValue(null);
            mocks.mockPrismaKnowledgeTag.create.mockResolvedValue({ id: 'tag-new-1', name: '新知识点' });
            mocks.mockPrismaErrorItem.update.mockResolvedValue({
                ...existingItem,
                knowledgePoints: '["新知识点"]',
            });

            const request = new Request('http://localhost/api/error-items/error-item-1', {
                method: 'PUT',
                body: JSON.stringify({ knowledgePoints: '["新知识点"]' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PUT(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            expect(response.status).toBe(200);

            // 验证 subjectKey 为空时，新建标签使用按名称推断的学科（math）
            expect(mocks.mockPrismaKnowledgeTag.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ subject: 'math' }),
                })
            );
        });
    });

    describe('GET /api/error-items/list (获取错题列表)', () => {
        it('应该返回用户的错题（分页响应）', async () => {
            const errorItems = [
                { id: '1', questionText: '题目1', userId: 'user-123', _count: { practiceRecords: 0 } },
                { id: '2', questionText: '题目2', userId: 'user-123', _count: { practiceRecords: 0 } },
            ];
            mocks.mockPrismaErrorItem.count.mockResolvedValue(2);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue(errorItems);

            const request = new Request('http://localhost/api/error-items/list');
            const response = await GET_LIST(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.items).toHaveLength(2);
            expect(data.total).toBe(2);
            expect(data.page).toBe(1);
            expect(data.pageSize).toBe(18);
            expect(data.totalPages).toBe(1);
        });

        it('应该支持按科目筛选', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(1);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
                { id: '1', questionText: '数学题', subjectId: 'math-id', _count: { practiceRecords: 0 } },
            ]);

            const request = new Request('http://localhost/api/error-items/list?subjectId=math-id');
            const response = await GET_LIST(request);

            expect(response.status).toBe(200);
            // 验证查询时使用了 subjectId 筛选
            expect(mocks.mockPrismaErrorItem.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        subjectId: 'math-id',
                    }),
                })
            );
        });

        it('应该支持搜索查询', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);

            const request = new Request('http://localhost/api/error-items/list?query=方程');
            const response = await GET_LIST(request);

            expect(response.status).toBe(200);
            // 搜索条件现在被包装在 AND 数组中，以便与其他筛选条件正确组合
            expect(mocks.mockPrismaErrorItem.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        AND: expect.arrayContaining([
                            expect.objectContaining({
                                OR: expect.any(Array),
                            }),
                        ]),
                    }),
                })
            );
        });

        it.each([
            ['new', masteryStatusWhere('new', 50)],
            ['reviewing', masteryStatusWhere('reviewing', 50)],
            ['mastered', masteryStatusWhere('mastered', 50)],
        ] as const)('应该支持按复习状态 %s 筛选', async (status, condition) => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);

            const request = new Request(`http://localhost/api/error-items/list?mastery=${status}`);
            const response = await GET_LIST(request);

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaErrorItem.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ AND: [condition] }),
                })
            );
        });

        it('列表应返回每道题的复习状态', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(3);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([
                { id: 'a', masteryProbability: null, _count: { practiceRecords: 0 } },
                { id: 'b', masteryProbability: 0.49, _count: { practiceRecords: 2 } },
                { id: 'c', masteryProbability: 0.5, _count: { practiceRecords: 1 } },
            ]);

            const response = await GET_LIST(new Request('http://localhost/api/error-items/list'));
            const data = await response.json();

            expect(data.items.map((item: { masteryStatus: string }) => item.masteryStatus)).toEqual(['new', 'reviewing', 'mastered']);
            expect(data.items[0]).not.toHaveProperty('_count');
        });

        it('应该支持按知识点标签筛选', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);

            const request = new Request('http://localhost/api/error-items/list?tag=一元一次方程');
            const response = await GET_LIST(request);

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaErrorItem.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        AND: [{
                            OR: [
                                { tags: { some: { name: '一元一次方程' } } },
                                { knowledgePoints: { contains: '"一元一次方程"' } },
                            ],
                        }],
                    }),
                })
            );
        });

        it('按知识点筛选时不应把名称包含该词的其他标签算进来', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);

            await GET_LIST(new Request('http://localhost/api/error-items/list?tag=函数'));

            const where = mocks.mockPrismaErrorItem.findMany.mock.calls.at(-1)?.[0].where;
            // 旧字段按带引号的完整 JSON 元素匹配，"函数" 不会命中 ["二次函数"]
            expect(where.knowledgePoints).toBeUndefined();
            const legacy = where.AND[0].OR[1].knowledgePoints.contains as string;
            expect(JSON.stringify(['二次函数']).includes(legacy)).toBe(false);
            expect(JSON.stringify(['函数', '二次函数']).includes(legacy)).toBe(true);
        });

        it('应该支持按时间范围筛选（最近一周）', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);

            const request = new Request('http://localhost/api/error-items/list?timeRange=week');
            const response = await GET_LIST(request);

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaErrorItem.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        createdAt: expect.objectContaining({
                            gte: expect.any(Date),
                        }),
                    }),
                })
            );
        });

        it('应该支持按试卷等级筛选', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaErrorItem.findMany.mockResolvedValue([]);

            const request = new Request('http://localhost/api/error-items/list?paperLevel=A');
            const response = await GET_LIST(request);

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaErrorItem.findMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({
                        paperLevel: 'A',
                    }),
                })
            );
        });
    });

    describe('PUT /api/error-items/[id]/figure-image (上传配图)', () => {
        const upload = 'data:image/png;base64,iVBORw0KGgo=';

        beforeEach(() => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ userId: 'user-123' });
        });

        it('保存上传配图并切到 upload 来源', async () => {
            mocks.mockPrismaErrorItem.update.mockResolvedValue({ figureUploadImage: upload, figureSource: 'upload' });
            const response = await PUT_FIGURE_IMAGE(new Request('http://localhost/api/error-items/e1/figure-image', {
                method: 'PUT',
                body: JSON.stringify({ imageDataUrl: upload }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ figureUploadImage: upload, figureSource: 'upload' });
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data).toEqual({
                figureUploadImage: upload,
                figureSource: 'upload',
                hasFigure: true,
            });
        });

        it.each(['', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,', 'plain text'])('拒绝非法配图 %s', async (imageDataUrl) => {
            const response = await PUT_FIGURE_IMAGE(new Request('http://localhost/api/error-items/e1/figure-image', {
                method: 'PUT',
                body: JSON.stringify({ imageDataUrl }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(400);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it('不能上传到其他用户的题目', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ userId: 'other-user' });
            const response = await PUT_FIGURE_IMAGE(new Request('http://localhost/api/error-items/e1/figure-image', {
                method: 'PUT',
                body: JSON.stringify({ imageDataUrl: upload }),
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(404);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });
    });

    describe('DELETE /api/error-items/[id]/figure-image (删除上传配图)', () => {
        it('无其他配图时清空上传配图并复位为无配图', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({
                userId: 'user-123',
                figureSvg: null,
                figureImage: null,
                figureSource: 'upload',
            });
            mocks.mockPrismaErrorItem.update.mockResolvedValue({
                hasFigure: false,
                figureUploadImage: null,
                figureSource: 'svg',
            });

            const response = await DELETE_FIGURE_IMAGE(new Request('http://localhost/api/error-items/e1/figure-image', {
                method: 'DELETE',
            }), { params: Promise.resolve({ id: 'e1' }) });

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data).toEqual({
                figureUploadImage: null,
                figureSource: 'svg',
                hasFigure: false,
            });
        });

        it('仍有裁剪原配图时删除上传配图并回退到 image 来源', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({
                userId: 'user-123',
                figureSvg: null,
                figureImage: 'data:image/png;base64,QUJD',
                figureSource: 'upload',
            });
            mocks.mockPrismaErrorItem.update.mockResolvedValue({
                hasFigure: true,
                figureUploadImage: null,
                figureSource: 'image',
            });

            const response = await DELETE_FIGURE_IMAGE(new Request('http://localhost/api/error-items/e1/figure-image', {
                method: 'DELETE',
            }), { params: Promise.resolve({ id: 'e1' }) });

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaErrorItem.update.mock.calls[0][0].data).toEqual({
                figureUploadImage: null,
                figureSource: 'image',
                hasFigure: true,
            });
        });

        it('不能删除其他用户题目的上传配图', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ userId: 'other-user' });
            const response = await DELETE_FIGURE_IMAGE(new Request('http://localhost/api/error-items/e1/figure-image', {
                method: 'DELETE',
            }), { params: Promise.resolve({ id: 'e1' }) });
            expect(response.status).toBe(404);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });
    });

    describe('PATCH /api/error-items/[id]/notes (更新笔记)', () => {
        beforeEach(() => {
            // 默认题目属于当前用户
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ userId: 'user-123' });
        });

        it('不能修改其他用户题目的笔记', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({ userId: 'other-user' });

            const request = new Request('http://localhost/api/error-items/error-item-1/notes', {
                method: 'PATCH',
                body: JSON.stringify({ userNotes: '篡改' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH_NOTES(request, { params: Promise.resolve({ id: 'error-item-1' }) });

            expect(response.status).toBe(404);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it('笔记不是字符串时返回 400', async () => {
            const request = new Request('http://localhost/api/error-items/error-item-1/notes', {
                method: 'PATCH',
                body: JSON.stringify({ userNotes: { html: '<b>x</b>' } }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH_NOTES(request, { params: Promise.resolve({ id: 'error-item-1' }) });

            expect(response.status).toBe(400);
            expect(mocks.mockPrismaErrorItem.update).not.toHaveBeenCalled();
        });

        it('应该成功更新用户笔记', async () => {
            const existingItem = {
                id: 'error-item-1',
                userId: 'user-123',
                userNotes: '',
            };
            mocks.mockPrismaErrorItem.update.mockResolvedValue({
                ...existingItem,
                userNotes: '这道题需要注意移项变号',
            });

            const request = new Request('http://localhost/api/error-items/error-item-1/notes', {
                method: 'PATCH',
                body: JSON.stringify({ userNotes: '这道题需要注意移项变号' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH_NOTES(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.userNotes).toBe('这道题需要注意移项变号');
        });

        it('应该成功清空笔记', async () => {
            const existingItem = {
                id: 'error-item-1',
                userId: 'user-123',
                userNotes: '旧笔记内容',
            };
            mocks.mockPrismaErrorItem.update.mockResolvedValue({
                ...existingItem,
                userNotes: '',
            });

            const request = new Request('http://localhost/api/error-items/error-item-1/notes', {
                method: 'PATCH',
                body: JSON.stringify({ userNotes: '' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH_NOTES(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.userNotes).toBe('');
        });

        it('应该成功保存长笔记', async () => {
            const longNote = '这是一段很长的笔记内容。'.repeat(100);
            mocks.mockPrismaErrorItem.update.mockResolvedValue({
                id: 'error-item-1',
                userId: 'user-123',
                userNotes: longNote,
            });

            const request = new Request('http://localhost/api/error-items/error-item-1/notes', {
                method: 'PATCH',
                body: JSON.stringify({ userNotes: longNote }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH_NOTES(request, { params: Promise.resolve({ id: 'error-item-1' }) });

            expect(response.status).toBe(200);
        });

        it('应该拒绝未登录用户', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue(null);
            mocks.mockPrismaUser.findFirst.mockResolvedValue(null);

            const request = new Request('http://localhost/api/error-items/error-item-1/notes', {
                method: 'PATCH',
                body: JSON.stringify({ userNotes: '笔记' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH_NOTES(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBeDefined();
        });

        it('应该处理数据库错误', async () => {
            mocks.mockPrismaErrorItem.update.mockRejectedValue(new Error('Database error'));

            const request = new Request('http://localhost/api/error-items/error-item-1/notes', {
                method: 'PATCH',
                body: JSON.stringify({ userNotes: '笔记' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH_NOTES(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(500);
            expect(data.message).toBe('Failed to update notes');
        });
    });

    describe('DELETE /api/error-items/[id]/delete (删除错题)', () => {
        it('应该成功删除自己的错题', async () => {
            const existingItem = {
                id: 'error-item-1',
                userId: 'user-123',
                questionText: '要删除的错题',
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(existingItem);
            mocks.mockPrismaErrorItem.delete.mockResolvedValue(existingItem);

            const request = new Request('http://localhost/api/error-items/error-item-1/delete', {
                method: 'DELETE',
            });

            const response = await DELETE_ITEM(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.message).toBe('Deleted successfully');
            expect(mocks.mockPrismaErrorItem.delete).toHaveBeenCalledWith({
                where: { id: 'error-item-1' },
            });
        });

        it('应该返回 404 当错题不存在', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(null);

            const request = new Request('http://localhost/api/error-items/not-exist/delete', {
                method: 'DELETE',
            });

            const response = await DELETE_ITEM(request, { params: Promise.resolve({ id: 'not-exist' }) });
            const data = await response.json();

            expect(response.status).toBe(404);
            expect(data.message).toBe('Item not found');
            expect(mocks.mockPrismaErrorItem.delete).not.toHaveBeenCalled();
        });

        it('应该拒绝删除其他用户的错题', async () => {
            const existingItem = {
                id: 'error-item-1',
                userId: 'other-user-id', // 不同的用户
                questionText: '其他人的错题',
            };
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue(existingItem);

            const request = new Request('http://localhost/api/error-items/error-item-1/delete', {
                method: 'DELETE',
            });

            const response = await DELETE_ITEM(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(403);
            expect(data.message).toContain('Only the owner or an administrator');
            expect(mocks.mockPrismaErrorItem.delete).not.toHaveBeenCalled();
        });

        it('应该拒绝未登录用户', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue(null);
            mocks.mockPrismaUser.findFirst.mockResolvedValue(null);

            const request = new Request('http://localhost/api/error-items/error-item-1/delete', {
                method: 'DELETE',
            });

            const response = await DELETE_ITEM(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBeDefined();
        });

        it('应该处理数据库错误', async () => {
            mocks.mockPrismaErrorItem.findUnique.mockResolvedValue({
                id: 'error-item-1',
                userId: 'user-123',
            });
            mocks.mockPrismaErrorItem.delete.mockRejectedValue(new Error('Database error'));

            const request = new Request('http://localhost/api/error-items/error-item-1/delete', {
                method: 'DELETE',
            });

            const response = await DELETE_ITEM(request, { params: Promise.resolve({ id: 'error-item-1' }) });
            const data = await response.json();

            expect(response.status).toBe(500);
            expect(data.message).toBe('Failed to delete error item');
        });
    });
});
