/**
 * /api/admin/users API 集成测试
 * 测试管理员用户管理接口
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { compareSync } from 'bcryptjs';

// Use vi.hoisted to ensure mocks are initialized before module imports
const mocks = vi.hoisted(() => ({
    mockPrismaUser: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    mockAiUsage: { groupBy: vi.fn() },
    mockAiCompletion: { groupBy: vi.fn() },
    mockSession: {
        user: {
            id: 'admin-id',
            email: 'admin@localhost',
            role: 'admin',
        },
        expires: '2025-12-31',
    },
    adminDbUser: {
        id: 'admin-id',
        email: 'admin@localhost',
        name: 'Admin',
        role: 'admin',
        isActive: true,
    },
}));

// Mock Prisma client
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.mockPrismaUser,
        aiUsage: mocks.mockAiUsage,
        aiCompletion: mocks.mockAiCompletion,
    },
}));

// Mock next-auth
vi.mock('next-auth', () => ({
    getServerSession: vi.fn(() => Promise.resolve(mocks.mockSession)),
}));

vi.mock('@/lib/auth', () => ({
    authOptions: {},
}));

// Import after mocks
import { GET, POST } from '@/app/api/admin/users/route';
import { PATCH, DELETE } from '@/app/api/admin/users/[id]/route';
import { getServerSession } from 'next-auth';

describe('/api/admin/users', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // Reset session to admin by default
        vi.mocked(getServerSession).mockResolvedValue(mocks.mockSession);
        // withAdmin 包装器需要通过 prisma 查询用户
        mocks.mockPrismaUser.findUnique.mockResolvedValue(mocks.adminDbUser);
    });

    describe('GET /api/admin/users', () => {
        it('应该返回所有用户列表', async () => {
            const mockUsers = [
                {
                    id: 'user-1',
                    name: 'User 1',
                    email: 'user1@example.com',
                    role: 'user',
                    isActive: true,
                    createdAt: new Date(),
                    _count: { errorItems: 5, practiceRecords: 10 },
                },
                {
                    id: 'user-2',
                    name: 'User 2',
                    email: 'user2@example.com',
                    role: 'user',
                    isActive: false,
                    createdAt: new Date(),
                    _count: { errorItems: 0, practiceRecords: 0 },
                },
            ];
            mocks.mockPrismaUser.findMany.mockResolvedValue(mockUsers);
            mocks.mockAiUsage.groupBy.mockResolvedValue([{ userId: 'user-1', _count: { _all: 7 } }]);
            mocks.mockAiCompletion.groupBy.mockResolvedValue([{ userId: 'user-1', _sum: { inputTokens: 1200, cachedInputTokens: 800, outputTokens: null } }]);

            const response = await GET();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data).toHaveLength(2);
            expect(data[0].email).toBe('user1@example.com');
            // 附带今日 AI 调用次数，没有记录的用户为 0
            expect(data.map((user: { aiUsageToday: number }) => user.aiUsageToday)).toEqual([7, 0]);
            expect(mocks.mockAiUsage.groupBy).toHaveBeenCalledWith(expect.objectContaining({ by: ['userId'] }));
            // 附带今日 token 用量，缺失的合计按 0 处理
            expect(data.map((user: { aiTokensToday: unknown }) => user.aiTokensToday)).toEqual([{ input: 1200, cached: 800, output: 0 }, { input: 0, cached: 0, output: 0 }]);
            expect(mocks.mockAiCompletion.groupBy).toHaveBeenCalledWith(expect.objectContaining({ by: ['userId'], _sum: { inputTokens: true, cachedInputTokens: true, outputTokens: true } }));
        });

        it('scope=switchable 时仅返回启用的非管理员精简字段，不触发统计聚合', async () => {
            const switchable = [
                { id: 'child-1', name: '老大', email: 'c1@example.com' },
            ];
            mocks.mockPrismaUser.findMany.mockResolvedValue(switchable);

            const response = await GET(new Request('http://localhost/api/admin/users?scope=switchable'));
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data).toEqual(switchable);
            expect(mocks.mockPrismaUser.findMany).toHaveBeenCalledWith({
                where: { isActive: true, role: { not: 'admin' } },
                orderBy: { createdAt: 'desc' },
                select: { id: true, name: true, email: true },
            });
            expect(mocks.mockAiUsage.groupBy).not.toHaveBeenCalled();
            expect(mocks.mockAiCompletion.groupBy).not.toHaveBeenCalled();
        });

        it('应该拒绝非管理员访问', async () => {
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'user-id', email: 'user@example.com', role: 'user' },
                expires: '2025-12-31',
            });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...mocks.adminDbUser, id: 'user-id', email: 'user@example.com', role: 'user' });

            const response = await GET();

            expect(response.status).toBe(403);
        });

        it('应该拒绝未登录用户', async () => {
            vi.mocked(getServerSession).mockResolvedValue(null);

            const response = await GET();

            expect(response.status).toBe(401);
        });
    });

    describe('POST /api/admin/users', () => {
        const createRequest = (body: unknown) => new Request('http://localhost/api/admin/users', {
            method: 'POST',
            body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json' },
        });

        it('管理员可创建普通学生账户且响应不含密码', async () => {
            mocks.mockPrismaUser.create.mockResolvedValue({
                id: 'child-id',
                name: 'Child',
                email: 'child@example.com',
                role: 'user',
                isActive: true,
                createdAt: new Date(),
            });

            const response = await POST(createRequest({ email: 'Child@Example.com', name: ' Child ', password: 'secret123' }));
            const data = await response.json();

            expect(response.status).toBe(201);
            expect(data).toMatchObject({ id: 'child-id', role: 'user' });
            expect(data).not.toHaveProperty('password');
            expect(mocks.mockPrismaUser.create).toHaveBeenCalledWith({
                data: expect.objectContaining({
                    email: 'child@example.com',
                    name: 'Child',
                    role: 'user',
                    password: expect.not.stringMatching(/^secret123$/),
                }),
                select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
            });
        });

        it('邮箱重复时返回 409', async () => {
            mocks.mockPrismaUser.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));

            const response = await POST(createRequest({ email: 'child@example.com', name: 'Child', password: 'secret123' }));

            expect(response.status).toBe(409);
        });

        it('密码少于 6 位时返回 400 且不创建', async () => {
            const response = await POST(createRequest({ email: 'child@example.com', name: 'Child', password: '12345' }));

            expect(response.status).toBe(400);
            expect(mocks.mockPrismaUser.create).not.toHaveBeenCalled();
        });

        it('普通用户不能创建账户', async () => {
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'user-id', email: 'user@example.com', role: 'user' },
                expires: '2025-12-31',
            });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...mocks.adminDbUser, id: 'user-id', email: 'user@example.com', role: 'user' });

            const response = await POST(createRequest({ email: 'child@example.com', name: 'Child', password: 'secret123' }));

            expect(response.status).toBe(403);
            expect(mocks.mockPrismaUser.create).not.toHaveBeenCalled();
        });
    });

    describe('PATCH /api/admin/users/[id]', () => {
        it('应该成功禁用用户', async () => {
            const targetUser = {
                id: 'target-user-id',
                email: 'user@example.com',
                isActive: false,
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'admin-id' ? mocks.adminDbUser : targetUser);
            mocks.mockPrismaUser.update.mockResolvedValue({ ...targetUser, isActive: false });

            const request = new Request('http://localhost/api/admin/users/target-user-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'target-user-id' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.isActive).toBe(false);
            expect(data).not.toHaveProperty('password');
            expect(mocks.mockPrismaUser.update).toHaveBeenCalledWith({
                where: { id: 'target-user-id' },
                data: { isActive: false },
                select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
            });
        });

        it('目标用户不存在时返回 404，不调用 update', async () => {
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'admin-id' ? mocks.adminDbUser : null);

            const request = new Request('http://localhost/api/admin/users/missing-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'missing-id' }) });

            expect(response.status).toBe(404);
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('应该成功启用用户', async () => {
            const targetUser = {
                id: 'target-user-id',
                email: 'user@example.com',
                isActive: true,
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'admin-id' ? mocks.adminDbUser : targetUser);
            mocks.mockPrismaUser.update.mockResolvedValue({ ...targetUser, isActive: true });

            const request = new Request('http://localhost/api/admin/users/target-user-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: true }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'target-user-id' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.isActive).toBe(true);
        });

        it('应该阻止禁用自己', async () => {
            const request = new Request('http://localhost/api/admin/users/admin-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot disable your own account');
        });

        it('应该阻止禁用超级管理员', async () => {
            const superAdmin = {
                id: 'super-admin-id',
                email: 'admin@localhost',
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'another-admin-id' ? { ...mocks.adminDbUser, id: 'another-admin-id', email: 'admin2@example.com' } : superAdmin);

            // 使用另一个管理员身份尝试禁用超级管理员
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'another-admin-id', email: 'admin2@example.com', role: 'admin' },
                expires: '2025-12-31',
            });

            const request = new Request('http://localhost/api/admin/users/super-admin-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'super-admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot disable super admin');
        });

        it('应该成功修改普通用户的角色', async () => {
            const targetUser = {
                id: 'target-user-id',
                email: 'user@example.com',
                role: 'user',
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'admin-id' ? mocks.adminDbUser : targetUser);
            mocks.mockPrismaUser.update.mockResolvedValue({ ...targetUser, role: 'admin' });

            const request = new Request('http://localhost/api/admin/users/target-user-id', {
                method: 'PATCH',
                body: JSON.stringify({ role: 'admin' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'target-user-id' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.role).toBe('admin');
            expect(data).not.toHaveProperty('password');
            expect(mocks.mockPrismaUser.update).toHaveBeenCalledWith({
                where: { id: 'target-user-id' },
                data: { role: 'admin' },
                select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
            });
        });

        it('应该成功重置密码并存 bcrypt 哈希，响应不含密码', async () => {
            const targetUser = {
                id: 'target-user-id',
                email: 'user@example.com',
                role: 'user',
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'admin-id' ? mocks.adminDbUser : targetUser);
            mocks.mockPrismaUser.update.mockResolvedValue({ ...targetUser, role: 'user' });

            const request = new Request('http://localhost/api/admin/users/target-user-id', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'new-pass-146' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'target-user-id' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data).not.toHaveProperty('password');
            const updateCall = mocks.mockPrismaUser.update.mock.calls[0][0] as { data: { password: string } };
            expect(updateCall.data.password).not.toBe('new-pass-146');
            expect(updateCall.data.password).toMatch(/^\$2[aby]\$/);
            expect(compareSync('new-pass-146', updateCall.data.password)).toBe(true);
        });

        it('管理员重置密码后应该立即解除该账号的登录失败锁定', async () => {
            const { loginAccountLimiter } = await import('@/lib/rate-limit');
            const email = 'locked-student@example.com';
            loginAccountLimiter.reset(email);
            for (let i = 0; i < 5; i += 1) {
                loginAccountLimiter.hit(email);
            }
            expect(loginAccountLimiter.retryAfter(email)).toBeGreaterThan(0);

            const targetUser = {
                id: 'target-user-id',
                email,
                role: 'user',
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'admin-id' ? mocks.adminDbUser : targetUser);
            mocks.mockPrismaUser.update.mockResolvedValue({ ...targetUser, role: 'user' });

            const request = new Request('http://localhost/api/admin/users/target-user-id', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'new-pass-reset' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'target-user-id' }) });

            expect(response.status).toBe(200);
            expect(loginAccountLimiter.retryAfter(email)).toBe(0);
        });

        it('应该阻止修改自己的角色', async () => {
            const request = new Request('http://localhost/api/admin/users/admin-id', {
                method: 'PATCH',
                body: JSON.stringify({ role: 'user' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot change your own role');
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('应该阻止修改超级管理员的角色', async () => {
            const superAdmin = {
                id: 'super-admin-id',
                email: 'admin@localhost',
                role: 'admin',
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'another-admin-id' ? { ...mocks.adminDbUser, id: 'another-admin-id', email: 'admin2@example.com' } : superAdmin);

            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'another-admin-id', email: 'admin2@example.com', role: 'admin' },
                expires: '2025-12-31',
            });

            const request = new Request('http://localhost/api/admin/users/super-admin-id', {
                method: 'PATCH',
                body: JSON.stringify({ role: 'user' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'super-admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot change super admin role');
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('请求体不是合法 JSON 或缺少 isActive 时返回 400', async () => {
            const invalidBody = new Request('http://localhost/api/admin/users/target-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: 'yes' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(invalidBody, { params: Promise.resolve({ id: 'target-id' }) });

            expect(response.status).toBe(400);
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();

            const missingField = new Request('http://localhost/api/admin/users/target-id', {
                method: 'PATCH',
                body: JSON.stringify({}),
                headers: { 'Content-Type': 'application/json' },
            });

            const response2 = await PATCH(missingField, { params: Promise.resolve({ id: 'target-id' }) });

            expect(response2.status).toBe(400);
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('应该拒绝非管理员访问', async () => {
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'user-id', email: 'user@example.com', role: 'user' },
                expires: '2025-12-31',
            });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...mocks.adminDbUser, id: 'user-id', email: 'user@example.com', role: 'user' });

            const request = new Request('http://localhost/api/admin/users/target-id', {
                method: 'PATCH',
                body: JSON.stringify({ isActive: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request, { params: Promise.resolve({ id: 'target-id' }) });

            expect(response.status).toBe(403);
        });
    });

    describe('DELETE /api/admin/users/[id]', () => {
        it('应该成功删除用户', async () => {
            const targetUser = {
                id: 'target-user-id',
                email: 'user@example.com',
                role: 'user',
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'admin-id' ? mocks.adminDbUser : targetUser);
            mocks.mockPrismaUser.delete.mockResolvedValue(targetUser);

            const request = new Request('http://localhost/api/admin/users/target-user-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'target-user-id' }) });
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.email).toBe('user@example.com');
            expect(data).not.toHaveProperty('password');
            expect(mocks.mockPrismaUser.delete).toHaveBeenCalledWith({
                where: { id: 'target-user-id' },
                select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
            });
        });

        it('目标用户不存在时返回 404，不调用 delete', async () => {
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'admin-id' ? mocks.adminDbUser : null);

            const request = new Request('http://localhost/api/admin/users/missing-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'missing-id' }) });

            expect(response.status).toBe(404);
            expect(mocks.mockPrismaUser.delete).not.toHaveBeenCalled();
        });

        it('应该阻止删除自己', async () => {
            const request = new Request('http://localhost/api/admin/users/admin-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot delete your own account');
        });

        it('应该阻止删除超级管理员', async () => {
            const superAdmin = {
                id: 'super-admin-id',
                email: 'admin@localhost',
                role: 'admin',
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'another-admin-id' ? { ...mocks.adminDbUser, id: 'another-admin-id', email: 'admin2@example.com' } : superAdmin);

            // 使用另一个管理员身份
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'another-admin-id', email: 'admin2@example.com', role: 'admin' },
                expires: '2025-12-31',
            });

            const request = new Request('http://localhost/api/admin/users/super-admin-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'super-admin-id' }) });

            expect(response.status).toBe(400);
            const data = await response.json();
            expect(data.message).toBe('Cannot delete super admin');
        });

        it('应该允许删除其他普通管理员', async () => {
            const otherAdmin = {
                id: 'other-admin-id',
                email: 'admin2@example.com',
                role: 'admin',
            };
            mocks.mockPrismaUser.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
                where.id === 'admin-id' ? mocks.adminDbUser : otherAdmin);
            mocks.mockPrismaUser.delete.mockResolvedValue(otherAdmin);

            const request = new Request('http://localhost/api/admin/users/other-admin-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'other-admin-id' }) });

            expect(response.status).toBe(200);
        });

        it('应该拒绝非管理员访问', async () => {
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'user-id', email: 'user@example.com', role: 'user' },
                expires: '2025-12-31',
            });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...mocks.adminDbUser, id: 'user-id', email: 'user@example.com', role: 'user' });

            const request = new Request('http://localhost/api/admin/users/target-id', {
                method: 'DELETE',
            });

            const response = await DELETE(request, { params: Promise.resolve({ id: 'target-id' }) });

            expect(response.status).toBe(403);
        });
    });
});
