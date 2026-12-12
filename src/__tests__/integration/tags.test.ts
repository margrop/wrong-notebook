/**
 * /api/tags API 集成测试
 * 测试标签统计和标签建议接口
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Use vi.hoisted to ensure mocks are initialized before module imports
const mocks = vi.hoisted(() => ({
    mockPrismaErrorItem: {
        findMany: vi.fn(),
        count: vi.fn(),
    },
    mockPrismaKnowledgeTag: {
        findMany: vi.fn(),
    },
    mockPrismaUser: {
        findUnique: vi.fn(),
    },
    mockPrismaSubject: {
        findMany: vi.fn(),
    },
    mockPrismaNotebookShare: {
        findMany: vi.fn(),
    },
    mockGetServerSession: vi.fn(),
}));

// Mock Prisma client
vi.mock('@/lib/prisma', () => ({
    prisma: {
        errorItem: mocks.mockPrismaErrorItem,
        knowledgeTag: mocks.mockPrismaKnowledgeTag,
        user: mocks.mockPrismaUser,
        subject: mocks.mockPrismaSubject,
        notebookShare: mocks.mockPrismaNotebookShare,
    },
}));

// Mock next-auth
vi.mock('next-auth', () => ({
    getServerSession: mocks.mockGetServerSession,
}));

// Mock auth options
vi.mock('@/lib/auth', () => ({
    authOptions: {},
}));

// Import after mocks
import { GET as GET_STATS } from '@/app/api/tags/stats/route';
import { GET as GET_SUGGESTIONS } from '@/app/api/tags/suggestions/route';

describe('/api/tags', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // Default: no session
        mocks.mockGetServerSession.mockResolvedValue(null);
    });

    describe('GET /api/tags/stats (标签统计)', () => {
        beforeEach(() => {
            mocks.mockGetServerSession.mockResolvedValue({ user: { email: 'user@example.com' }, expires: '2099-01-01' });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com' });
            mocks.mockPrismaSubject.findMany.mockResolvedValue([]);
            mocks.mockPrismaNotebookShare.findMany.mockResolvedValue([]);
            nextId = 0;
        });

        let nextId = 0;
        const tagRow = (name: string, count: number, subject = 'math', tagSet = 'default') =>
            ({ id: `tag-${++nextId}`, name, subject, tagSet, _count: { errorItems: count } });
        const statsRequest = (query = '') => new Request(`http://localhost/api/tags/stats${query}`);

        it('未登录时返回 401，且不查询错题', async () => {
            mocks.mockGetServerSession.mockResolvedValue(null);

            const response = await GET_STATS(statsRequest());

            expect(response.status).toBe(401);
            expect(mocks.mockPrismaKnowledgeTag.findMany).not.toHaveBeenCalled();
        });

        it('只统计当前用户的错题，按标签关系计数而不读取弃用的 knowledgePoints', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue([]);

            await GET_STATS(statsRequest());

            expect(mocks.mockPrismaErrorItem.count).toHaveBeenCalledWith({ where: { userId: 'user-1', subjectId: null } });
            expect(mocks.mockPrismaKnowledgeTag.findMany).toHaveBeenCalledWith({
                where: { errorItems: { some: { userId: 'user-1', subjectId: null } } },
                select: {
                    id: true,
                    name: true,
                    subject: true,
                    tagSet: true,
                    _count: { select: { errorItems: { where: { userId: 'user-1', subjectId: null } } } },
                },
            });
            expect(mocks.mockPrismaErrorItem.findMany).not.toHaveBeenCalled();
        });

        it('应该返回按使用次数降序的标签统计', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(3);
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue([
                tagRow('移项', 1), tagRow('一元一次方程', 2), tagRow('函数', 2), tagRow('图像', 1),
            ]);

            const response = await GET_STATS(statsRequest());
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.total).toBe(3);
            expect(data.uniqueTags).toBe(4);
            const counts = data.stats.map((s: { count: number }) => s.count);
            expect(counts).toEqual([...counts].sort((a, b) => b - a));
        });

        it('同一体系、同一学科下的同名标签（不同年级）合并计数', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(4);
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue([
                tagRow('一元一次方程', 2), tagRow('一元一次方程', 1), tagRow('函数', 1),
            ]);

            const data = await (await GET_STATS(statsRequest())).json();

            expect(data.stats).toEqual([
                { tag: '一元一次方程', count: 3, subject: 'math', tagSet: 'default', tagIds: ['tag-1', 'tag-2'] },
                { tag: '函数', count: 1, subject: 'math', tagSet: 'default', tagIds: ['tag-3'] },
            ]);
        });

        it('不同体系或不同学科的同名标签分别计数', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(6);
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue([
                tagRow('一元一次方程', 3), tagRow('一元一次方程', 2, 'math', 'cnm'), tagRow('一元一次方程', 1, 'physics'),
            ]);

            const data = await (await GET_STATS(statsRequest())).json();

            expect(data.uniqueTags).toBe(3);
            expect(data.stats.map((s: { tagSet: string; subject: string; count: number }) => [s.tagSet, s.subject, s.count])).toEqual([
                ['default', 'math', 3], ['cnm', 'math', 2], ['default', 'physics', 1],
            ]);
        });

        it('传入 tagSet 时只查询该体系的标签', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue([]);

            await GET_STATS(statsRequest('?tagSet=cnm'));

            expect(mocks.mockPrismaKnowledgeTag.findMany).toHaveBeenCalledWith(expect.objectContaining({
                where: { errorItems: { some: { userId: 'user-1', subjectId: null } }, tagSet: 'cnm' },
            }));
        });

        it('应该处理空的错题列表', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(0);
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue([]);

            const response = await GET_STATS(statsRequest());
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.stats).toEqual([]);
            expect(data.total).toBe(0);
            expect(data.uniqueTags).toBe(0);
        });

        it('没有标签的错题计入总数但不产生标签', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(3);
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue([tagRow('有效标签', 1)]);

            const data = await (await GET_STATS(statsRequest())).json();

            expect(data.total).toBe(3);
            expect(data.uniqueTags).toBe(1);
        });

        it('应该处理数据库错误', async () => {
            mocks.mockPrismaErrorItem.count.mockResolvedValue(1);
            mocks.mockPrismaKnowledgeTag.findMany.mockRejectedValue(
                new Error('Database connection failed')
            );

            const response = await GET_STATS(statsRequest());
            const data = await response.json();

            expect(response.status).toBe(500);
            expect(data.message).toBe('Failed to get tag statistics');
        });
    });

    describe('GET /api/tags/suggestions (标签建议)', () => {
        // Helper to create mock tag data (simulates KnowledgeTag from DB)
        const createMockTag = (name: string, subject = 'math', isSystem = true, hasChildren = false) => ({
            id: `tag-${name}`,
            name,
            subject,
            parentId: null,
            userId: null,
            isSystem,
            children: hasChildren ? [{ id: 'child' }] : [],
        });

        beforeEach(() => {
            mocks.mockGetServerSession.mockResolvedValue({
                user: { email: 'test@example.com' },
                expires: '2099-01-01',
            });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({
                id: 'user-1',
                email: 'test@example.com',
                isActive: true,
            });
            // Default: return empty tags
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue([]);
        });

        it('未登录访问应返回 401', async () => {
            mocks.mockGetServerSession.mockResolvedValue(null);
            const response = await GET_SUGGESTIONS(new Request('http://localhost/api/tags/suggestions'));
            expect(response.status).toBe(401);
            expect(mocks.mockPrismaKnowledgeTag.findMany).not.toHaveBeenCalled();
        });

        it('禁用账号访问应返回 401', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue({
                id: 'user-1',
                email: 'test@example.com',
                isActive: false,
            });
            const response = await GET_SUGGESTIONS(new Request('http://localhost/api/tags/suggestions'));
            expect(response.status).toBe(401);
            expect(mocks.mockPrismaKnowledgeTag.findMany).not.toHaveBeenCalled();
        });

        it('默认按 default 标签体系过滤，传入 tagSet 时按指定体系隔离', async () => {
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue([
                createMockTag('一元一次方程'),
            ]);

            const defaultRes = await GET_SUGGESTIONS(new Request('http://localhost/api/tags/suggestions'));
            expect(defaultRes.status).toBe(200);
            expect(mocks.mockPrismaKnowledgeTag.findMany).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ tagSet: 'default' }),
                })
            );

            const customRes = await GET_SUGGESTIONS(new Request('http://localhost/api/tags/suggestions?tagSet=cnm'));
            expect(customRes.status).toBe(200);
            expect(mocks.mockPrismaKnowledgeTag.findMany).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ tagSet: 'cnm' }),
                })
            );
        });

        it('应该返回所有叶子标签建议（无搜索词）', async () => {
            const mockTags = [
                createMockTag('一元一次方程'),
                createMockTag('二元一次方程'),
                createMockTag('父节点', 'math', true, true), // 有子节点，不应返回
            ];
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue(mockTags);

            const request = new Request('http://localhost/api/tags/suggestions');
            const response = await GET_SUGGESTIONS(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.suggestions).toBeDefined();
            expect(Array.isArray(data.suggestions)).toBe(true);
            expect(data.suggestions).toContain('一元一次方程');
            expect(data.suggestions).toContain('二元一次方程');
            expect(data.suggestions).not.toContain('父节点');
        });

        it('应该根据搜索词过滤标签', async () => {
            const mockTags = [
                createMockTag('一元一次方程'),
                createMockTag('二元一次方程'),
                createMockTag('函数'),
            ];
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue(mockTags);

            const request = new Request('http://localhost/api/tags/suggestions?q=方程');
            const response = await GET_SUGGESTIONS(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.suggestions).toContain('一元一次方程');
            expect(data.suggestions).toContain('二元一次方程');
            expect(data.suggestions).not.toContain('函数');
        });

        it('应该支持大小写不敏感搜索', async () => {
            const mockTags = [
                createMockTag('Function'),
                createMockTag('Array'),
            ];
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue(mockTags);

            const request = new Request('http://localhost/api/tags/suggestions?q=function');
            const response = await GET_SUGGESTIONS(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.suggestions).toContain('Function');
        });

        it('应该返回系统标签和用户自定义标签', async () => {
            mocks.mockGetServerSession.mockResolvedValue({
                user: { email: 'test@example.com' }
            });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ id: 'user-1', email: 'test@example.com', isActive: true });

            const mockTags = [
                createMockTag('系统标签', 'math', true),
                { ...createMockTag('自定义标签', 'math', false), userId: 'user-1' },
            ];
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue(mockTags);

            const request = new Request('http://localhost/api/tags/suggestions');
            const response = await GET_SUGGESTIONS(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.suggestions).toContain('系统标签');
            expect(data.suggestions).toContain('自定义标签');
        });

        it('应该限制返回结果数量（最多 30 个）', async () => {
            // 创建超过 30 个标签
            const manyTags = Array.from({ length: 50 }, (_, i) =>
                createMockTag(`标签${i + 1}`)
            );
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue(manyTags);

            const request = new Request('http://localhost/api/tags/suggestions');
            const response = await GET_SUGGESTIONS(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.suggestions.length).toBeLessThanOrEqual(30);
        });

        it('应该处理空搜索词', async () => {
            const mockTags = [createMockTag('测试标签')];
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue(mockTags);

            const request = new Request('http://localhost/api/tags/suggestions?q=');
            const response = await GET_SUGGESTIONS(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.suggestions.length).toBeGreaterThan(0);
        });

        it('应该处理无匹配结果', async () => {
            const mockTags = [createMockTag('一元一次方程')];
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue(mockTags);

            const request = new Request('http://localhost/api/tags/suggestions?q=不存在的标签xyz');
            const response = await GET_SUGGESTIONS(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.suggestions).toEqual([]);
            expect(data.total).toBe(0);
        });

        it('应该处理数据库错误', async () => {
            mocks.mockPrismaKnowledgeTag.findMany.mockRejectedValue(
                new Error('Database connection failed')
            );

            const request = new Request('http://localhost/api/tags/suggestions');
            const response = await GET_SUGGESTIONS(request);
            const data = await response.json();

            expect(response.status).toBe(500);
            expect(data.message).toBe('Failed to get tag suggestions');
        });

        it('应该支持部分匹配', async () => {
            const mockTags = [
                createMockTag('一元一次方程'),
                createMockTag('二元一次方程'),
                createMockTag('一元二次方程'),
                createMockTag('函数'),
            ];
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue(mockTags);

            const request = new Request('http://localhost/api/tags/suggestions?q=一次');
            const response = await GET_SUGGESTIONS(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.suggestions).toContain('一元一次方程');
            expect(data.suggestions).toContain('二元一次方程');
            expect(data.suggestions).not.toContain('函数');
        });

        it('应该按学段过滤系统标签（含大学与课标高中根节点）并保留用户自定义标签', async () => {
            const mockTags = [
                { ...createMockTag('大一', 'math', true, true), id: 'root-uni' },
                { ...createMockTag('极限与连续', 'math', true, false), parentId: 'root-uni' },
                { ...createMockTag('高中 选必一', 'math', true, true), id: 'root-sh' },
                { ...createMockTag('空间向量', 'math', true, false), parentId: 'root-sh' },
                { ...createMockTag('七年级上', 'math', true, true), id: 'root-jh' },
                { ...createMockTag('有理数', 'math', true, false), parentId: 'root-jh' },
                { ...createMockTag('我的自定义标签', 'math', false, false), userId: 'user-1' },
            ];
            mocks.mockPrismaKnowledgeTag.findMany.mockResolvedValue(mockTags);

            const uniRes = await GET_SUGGESTIONS(new Request('http://localhost/api/tags/suggestions?stage=university'));
            const uniData = await uniRes.json();
            expect(uniRes.status).toBe(200);
            expect(uniData.suggestions).toEqual(['极限与连续', '我的自定义标签']);

            const shRes = await GET_SUGGESTIONS(new Request('http://localhost/api/tags/suggestions?stage=senior_high'));
            const shData = await shRes.json();
            expect(shRes.status).toBe(200);
            expect(shData.suggestions).toEqual(['空间向量', '我的自定义标签']);
        });
    });

    describe('POST /api/tags (创建标签)', () => {
        beforeEach(() => {
            mocks.mockGetServerSession.mockResolvedValue({ user: { email: 'user@example.com' }, expires: '2099-01-01' });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com' });
        });

        it('缺少 name 或 subject 时返回 400', async () => {
            const { POST } = await import('@/app/api/tags/route');
            for (const body of [{ name: '标签' }, { subject: 'math' }, { name: '', subject: 'math' }]) {
                const response = await POST(new Request('http://localhost/api/tags', {
                    method: 'POST',
                    body: JSON.stringify(body),
                    headers: { 'Content-Type': 'application/json' },
                }));
                expect(response.status).toBe(400);
            }
        });

        it('parentId 为 null、tagSet 为空串时按缺省处理，不返回 400', async () => {
            const { POST } = await import('@/app/api/tags/route');
            const response = await POST(new Request('http://localhost/api/tags', {
                method: 'POST',
                body: JSON.stringify({ name: '标签', subject: 'math', parentId: null, tagSet: '  ' }),
                headers: { 'Content-Type': 'application/json' },
            }));
            expect(response.status).not.toBe(400);
        });

        it('parentId 为非法类型时返回 400', async () => {
            const { POST } = await import('@/app/api/tags/route');
            const response = await POST(new Request('http://localhost/api/tags', {
                method: 'POST',
                body: JSON.stringify({ name: '标签', subject: 'math', parentId: 123 }),
                headers: { 'Content-Type': 'application/json' },
            }));
            expect(response.status).toBe(400);
        });
    });

    describe('DELETE /api/tags (删除标签)', () => {
        beforeEach(() => {
            mocks.mockGetServerSession.mockResolvedValue({ user: { email: 'user@example.com' }, expires: '2099-01-01' });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com' });
        });

        it('缺少 id 查询参数时返回 400', async () => {
            const { DELETE } = await import('@/app/api/tags/route');
            const response = await DELETE(new Request('http://localhost/api/tags'));
            expect(response.status).toBe(400);
        });
    });
});
