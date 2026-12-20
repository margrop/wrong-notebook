/**
 * /api/user API 集成测试
 * 测试用户信息获取和更新接口
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { masteryStatusWhere } from '@/lib/mastery-status';

// Use vi.hoisted to ensure mocks are initialized before module imports
const mocks = vi.hoisted(() => ({
    notifyAiAccountUsersDeleted: vi.fn(),
    cookieValue: undefined as string | undefined,
    cookieStore: {
        get: vi.fn(),
        set: vi.fn(),
        delete: vi.fn(),
    },
    mockPrismaUser: {
        findUnique: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    mockPrismaErrorItem: {
        updateMany: vi.fn(async () => ({ count: 0 })),
    },
    mockSession: {
        user: {
            email: 'test@example.com',
            name: 'Test User',
        },
    },
}));

// Mock Prisma client
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.mockPrismaUser,
        $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn({ user: mocks.mockPrismaUser, errorItem: mocks.mockPrismaErrorItem })),
    },
}));

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => mocks.cookieStore) }));

// Mock next-auth
vi.mock('next-auth', () => ({
    getServerSession: vi.fn(() => Promise.resolve(mocks.mockSession)),
}));

vi.mock('@/lib/auth', () => ({
    authOptions: {},
}));

// Mock bcryptjs
vi.mock('bcryptjs', () => ({
    hash: vi.fn((password: string) => Promise.resolve(`hashed_${password}`)),
    compare: vi.fn((password: string, hashed: string) => Promise.resolve(hashed === `hashed_${password}`)),
}));

vi.mock('@/lib/ai/account-provider', () => ({ notifyAiAccountUsersDeleted: mocks.notifyAiAccountUsersDeleted }));

// Import after mocks
import { DELETE, GET, PATCH } from '@/app/api/user/route';
import type { Session } from 'next-auth';

describe('/api/user', () => {
    const defaultDbUser = {
        id: 'user-1',
        email: 'test@example.com',
        name: 'Test User',
        role: 'user',
        password: 'hashed_secret1',
    };
    const viewTarget = {
        id: 'child-1',
        email: 'child@example.com',
        name: 'Child',
        role: 'user',
        password: 'hashed_childsecret',
    };

    beforeEach(() => {
        vi.clearAllMocks();
        mocks.cookieValue = undefined;
        mocks.cookieStore.get.mockImplementation(() => mocks.cookieValue ? { value: mocks.cookieValue } : undefined);
        // withUser 按 session 中的不可变 ID（旧测试 session 没有 ID 时按邮箱）读取当前账号。
        mocks.mockPrismaUser.findUnique.mockImplementation(async (args: { where?: { id?: string; email?: string } }) => {
            if (args.where?.id === 'child-1') return viewTarget;
            if (args.where?.id === 'admin-1') return { ...defaultDbUser, id: 'admin-1', email: 'admin@localhost', name: 'Admin', role: 'admin' };
            const email = args.where?.email;
            if (email === 'admin@localhost') return { ...defaultDbUser, id: 'admin-1', email, name: 'Admin', role: 'admin' };
            if (email === 'normaluser@example.com') return { ...defaultDbUser, id: 'normal-user-1', email };
            if (email === 'child@example.com') return viewTarget;
            if (email && email !== defaultDbUser.email) return { ...defaultDbUser, email };
            return defaultDbUser;
        });
    });

    describe('GET /api/user', () => {
        it('应该返回用户信息', async () => {
            const mockUser = {
                name: 'Test User',
                email: 'test@example.com',
                educationStage: 'junior_high',
                enrollmentYear: 2024,
            };
            mocks.mockPrismaUser.findUnique.mockResolvedValue(mockUser);

            const response = await GET();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.name).toBe('Test User');
            expect(data.email).toBe('test@example.com');
            expect(data.educationStage).toBe('junior_high');
        });

        it('应该返回 401 当用户不存在', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue(null);

            const response = await GET();
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBe('Authentication required');
        });

        it('账号停用时 GET 返回 401', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...defaultDbUser, isActive: false });

            const response = await GET();

            expect(response.status).toBe(401);
        });

        it('view-as 模式下 GET 返回目标账号资料', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'admin-1', email: 'admin@localhost', name: 'Admin', role: 'admin' },
                expires: '2099-01-01',
            });
            mocks.cookieValue = 'child-1';

            const response = await GET();
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.email).toBe('child@example.com');
            expect(mocks.mockPrismaUser.findUnique.mock.lastCall?.[0].select.adminOwnNotebookEnabled).toBe(false);
        });

        it('管理员本人可以读取错题导航开关', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValueOnce({
                user: { id: 'admin-1', email: 'admin@localhost', role: 'admin' },
                expires: '2099-01-01',
            });
            mocks.mockPrismaUser.findUnique.mockResolvedValueOnce({ ...defaultDbUser, id: 'admin-1', role: 'admin' });
            mocks.mockPrismaUser.findUnique.mockResolvedValueOnce({ adminOwnNotebookEnabled: false });

            const response = await GET();

            expect(response.status).toBe(200);
            expect(await response.json()).toMatchObject({ adminOwnNotebookEnabled: false });
            expect(mocks.mockPrismaUser.findUnique.mock.lastCall?.[0].select.adminOwnNotebookEnabled).toBe(true);
        });
    });

    describe('PATCH /api/user', () => {
        it('应该更新「导入前人工确认」偏好，包括关闭', async () => {
            mocks.mockPrismaUser.update.mockResolvedValue({ confirmBeforeImport: false });

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ confirmBeforeImport: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].data).toEqual({ confirmBeforeImport: false });
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].select.confirmBeforeImport).toBe(true);
        });

        it('应该更新「GeoGebra 动态演示」偏好，并在响应中返回该字段', async () => {
            mocks.mockPrismaUser.update.mockResolvedValue({ enableGeogebra: true });

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ enableGeogebra: true }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].data).toEqual({ enableGeogebra: true });
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].select.enableGeogebra).toBe(true);
        });

        it('应该更新「SVG 动画讲解」偏好，并在响应中返回该字段', async () => {
            mocks.mockPrismaUser.update.mockResolvedValue({ enableSvgAnimation: false });

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ enableSvgAnimation: false }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].data).toEqual({ enableSvgAnimation: false });
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].select.enableSvgAnimation).toBe(true);
        });

        it('应该更新界面主题偏好，并在响应中返回该字段', async () => {
            mocks.mockPrismaUser.update.mockResolvedValue({ themePreference: 'dark' });

            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ themePreference: 'dark' }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].data).toEqual({ themePreference: 'dark' });
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].select.themePreference).toBe(true);
        });

        it('应该更新手机底部第 4 个入口偏好', async () => {
            mocks.mockPrismaUser.update.mockResolvedValue({ mobileNavFourth: 'review' });

            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ mobileNavFourth: 'review' }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].data).toEqual({ mobileNavFourth: 'review' });
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].select.mobileNavFourth).toBe(true);
        });

        it.each(['paper', '', null])('应该拒绝非法的手机底部第 4 个入口 %s', async (mobileNavFourth) => {
            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ mobileNavFourth }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBeGreaterThanOrEqual(400);
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it.each([true, false])('管理员本人可以将错题导航设为 %s', async (adminOwnNotebookEnabled) => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValueOnce({
                user: { id: 'admin-1', email: 'admin@localhost', role: 'admin' },
                expires: '2099-01-01',
            });
            mocks.mockPrismaUser.update.mockResolvedValue({ adminOwnNotebookEnabled });
            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH', body: JSON.stringify({ adminOwnNotebookEnabled }),
            }));

            expect(response.status).toBe(200);
            expect(await response.json()).toMatchObject({ adminOwnNotebookEnabled });
            expect(mocks.mockPrismaUser.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { id: 'admin-1' }, data: { adminOwnNotebookEnabled },
            }));
        });

        it.each(['user', 'admin'])('普通用户或处于代看身份的管理员不能设置错题导航（%s）', async (role) => {
            const { getServerSession } = await import('next-auth');
            const id = role === 'admin' ? 'admin-1' : defaultDbUser.id;
            vi.mocked(getServerSession).mockResolvedValueOnce({
                user: { id, email: role === 'admin' ? 'admin@localhost' : defaultDbUser.email, role },
                expires: '2099-01-01',
            });
            if (role === 'admin') mocks.cookieValue = viewTarget.id;

            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH', body: JSON.stringify({ adminOwnNotebookEnabled: false }),
            }));

            expect(response.status).toBe(403);
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('应该拒绝不支持的主题偏好', async () => {
            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ themePreference: 'purple' }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(400);
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('应该更新已掌握阈值，并按新阈值同步错题的 masteryLevel', async () => {
            mocks.mockPrismaUser.update.mockResolvedValue({ id: 'user-1', masteryThreshold: 80 });

            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ masteryThreshold: 80 }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ masteryThreshold: 80 });
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].data).toEqual({ masteryThreshold: 80 });
            const syncCalls = mocks.mockPrismaErrorItem.updateMany.mock.calls as unknown as [{ where: unknown; data: unknown }][];
            expect(syncCalls.map(([args]) => args)).toEqual(expect.arrayContaining([
                expect.objectContaining({ where: { AND: expect.arrayContaining([{ userId: 'user-1', masteryLevel: { not: 2 } }, masteryStatusWhere('mastered', 80)]) }, data: { masteryLevel: 2 } }),
                expect.objectContaining({ data: { masteryLevel: 1 } }),
            ]));
        });

        it('未修改已掌握阈值时不同步 masteryLevel', async () => {
            mocks.mockPrismaUser.update.mockResolvedValue({ id: 'user-1', name: 'New Name' });

            await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ name: 'New Name' }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(mocks.mockPrismaErrorItem.updateMany).not.toHaveBeenCalled();
        });

        it.each([0, 101, 50.5, '60'])('已掌握阈值为 %s 时拒绝更新', async (value) => {
            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ masteryThreshold: value }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBeGreaterThanOrEqual(400);
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('GeoGebra 偏好不是布尔值时拒绝更新', async () => {
            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ enableGeogebra: 'yes' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);

            expect(response.status).toBeGreaterThanOrEqual(400);
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('应该成功更新用户名', async () => {
            const updatedUser = {
                name: 'New Name',
                email: 'test@example.com',
                educationStage: 'junior_high',
                enrollmentYear: 2024,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ name: 'New Name' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.name).toBe('New Name');
        });

        it('应该成功更新教育阶段', async () => {
            const updatedUser = {
                name: 'Test User',
                email: 'test@example.com',
                educationStage: 'senior_high',
                enrollmentYear: 2024,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ educationStage: 'senior_high' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.educationStage).toBe('senior_high');
        });

        it('应该成功更新入学年份', async () => {
            const updatedUser = {
                name: 'Test User',
                email: 'test@example.com',
                educationStage: 'junior_high',
                enrollmentYear: 2025,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ enrollmentYear: 2025 }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.enrollmentYear).toBe(2025);
        });

        it('应该忽略空字符串字段', async () => {
            const updatedUser = {
                name: 'Test User',
                email: 'test@example.com',
                educationStage: 'junior_high',
                enrollmentYear: 2024,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ name: '', email: '', educationStage: '' }),
                headers: { 'Content-Type': 'application/json' },
            });

            await PATCH(request);

            // 验证 update 被调用时，空字段不应该出现在 data 中
            expect(mocks.mockPrismaUser.update).toHaveBeenCalled();
            const updateCall = mocks.mockPrismaUser.update.mock.calls[0][0];
            expect(updateCall.data).not.toHaveProperty('name');
            expect(updateCall.data).not.toHaveProperty('email');
        });

        it('应该拒绝太短的密码', async () => {
            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: '123' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(400);
            expect(data.message).toBe('Password must be at least 6 characters');
        });

        it('应该拒绝超过 128 字符的密码', async () => {
            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'a'.repeat(129) }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(400);
        });

        it('应该拒绝超过 100 字符的昵称', async () => {
            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ name: '名'.repeat(101) }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(400);
        });

        it('应该成功更新密码（>=6字符）', async () => {
            const updatedUser = {
                name: 'Test User',
                email: 'test@example.com',
                educationStage: 'junior_high',
                enrollmentYear: 2024,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'newpassword123', currentPassword: 'secret1' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);

            expect(response.status).toBe(200);
            // 验证密码被哈希处理
            const updateCall = mocks.mockPrismaUser.update.mock.calls[0][0];
            expect(updateCall.data.password).toBe('hashed_newpassword123');
        });

        it('修改密码缺少当前密码时返回 400', async () => {
            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'newpassword123' }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(400);
            expect((await response.json()).message).toBe('Current password is required');
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('当前密码错误时返回 400，不更新密码', async () => {
            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'newpassword123', currentPassword: 'wrong' }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(400);
            expect((await response.json()).message).toBe('Incorrect current password');
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('管理员首次修改默认密码可不提供当前密码', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: { email: 'admin@localhost', name: 'Admin', role: 'admin' },
                expires: '2099-01-01',
            });
            mocks.mockPrismaUser.findUnique.mockResolvedValue({
                ...defaultDbUser, id: 'admin-1', email: 'admin@localhost', name: 'Admin', role: 'admin', password: 'hashed_123456',
            });
            mocks.mockPrismaUser.update.mockResolvedValue({ name: 'Admin', email: 'admin@localhost' });

            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'newAdminPassword123' }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaUser.update.mock.calls[0][0].data.password).toBe('hashed_newAdminPassword123');
        });

        it('邮箱撞上唯一约束时返回 409', async () => {
            mocks.mockPrismaUser.update.mockRejectedValue(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));

            const response = await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ email: 'taken@example.com' }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(response.status).toBe(409);
            expect((await response.json()).message).toBe('Email already exists');
        });

        it('view-as 模式下禁止修改目标账号的密码与邮箱', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'admin-1', email: 'admin@localhost', name: 'Admin', role: 'admin' },
                expires: '2099-01-01',
            });
            mocks.cookieValue = 'child-1';

            for (const body of [{ password: 'newChildPassword', currentPassword: 'childsecret' }, { email: 'new@example.com' }]) {
                const response = await PATCH(new Request('http://localhost/api/user', {
                    method: 'PATCH',
                    body: JSON.stringify(body),
                    headers: { 'Content-Type': 'application/json' },
                }));
                expect(response.status).toBe(403);
            }
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('应该接受 admin@localhost 邮箱格式', async () => {
            const updatedUser = {
                name: 'Admin',
                email: 'admin@localhost',
                educationStage: 'junior_high',
                enrollmentYear: 2025,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ email: 'admin@localhost' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.email).toBe('admin@localhost');
        });

        it('应该接受标准邮箱格式', async () => {
            const updatedUser = {
                name: 'User',
                email: 'user@example.com',
                educationStage: 'junior_high',
                enrollmentYear: 2025,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ email: 'user@example.com' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);

            expect(response.status).toBe(200);
        });

        it('应该拒绝无效邮箱格式', async () => {
            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ email: 'invalid-email' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(400);
            expect(data.message).toBe('Invalid email format');
        });
    });

    describe('角色权限测试', () => {
        it('管理员用户应该可以修改自己的信息', async () => {
            // 模拟管理员 session
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: {
                    email: 'admin@localhost',
                    name: 'Admin',
                    role: 'admin',
                },
                expires: '2025-12-31',
            });

            const updatedUser = {
                name: 'Updated Admin',
                email: 'admin@localhost',
                educationStage: 'junior_high',
                enrollmentYear: 2025,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ name: 'Updated Admin', educationStage: 'junior_high' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.name).toBe('Updated Admin');
        });

        it('普通用户应该可以修改自己的信息', async () => {
            // 模拟普通用户 session
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: {
                    email: 'user@example.com',
                    name: 'Normal User',
                    role: 'user',
                },
                expires: '2025-12-31',
            });

            const updatedUser = {
                name: 'Updated User',
                email: 'user@example.com',
                educationStage: 'senior_high',
                enrollmentYear: 2024,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ name: 'Updated User', educationStage: 'senior_high' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(200);
            expect(data.name).toBe('Updated User');
            expect(data.educationStage).toBe('senior_high');
        });

        it('未登录用户应该被拒绝访问 GET', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue(null);

            const response = await GET();
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBe('Authentication required');
        });

        it('未登录用户应该被拒绝访问 PATCH', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue(null);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ name: 'Hacker' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBe('Authentication required');
        });

        it('session 中没有 email 的用户应该被拒绝', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: {
                    name: 'No Email User',
                },
                expires: '2025-12-31',
            } as unknown as Session);

            const response = await GET();
            const data = await response.json();

            expect(response.status).toBe(401);
            expect(data.message).toBe('Authentication required');
        });

        it('管理员可以修改密码', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: {
                    email: 'admin@localhost',
                    name: 'Admin',
                    role: 'admin',
                },
                expires: '2025-12-31',
            });

            const updatedUser = {
                name: 'Admin',
                email: 'admin@localhost',
                educationStage: 'junior_high',
                enrollmentYear: 2025,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'newAdminPassword123', currentPassword: 'secret1' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);

            expect(response.status).toBe(200);
            // 验证密码被哈希
            const updateCall = mocks.mockPrismaUser.update.mock.calls[0][0];
            expect(updateCall.data.password).toBe('hashed_newAdminPassword123');
        });

        it('管理员不能把密码改回默认密码', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: { email: 'admin@localhost', name: 'Admin', role: 'admin' },
                expires: '2025-12-31',
            });

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: '123456' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);
            const data = await response.json();

            expect(response.status).toBe(400);
            expect(data.message).toBe('New password must not be the default password');
            expect(mocks.mockPrismaUser.update).not.toHaveBeenCalled();
        });

        it('普通用户可以修改密码', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: {
                    email: 'user@example.com',
                    name: 'Normal User',
                    role: 'user',
                },
                expires: '2025-12-31',
            });

            const updatedUser = {
                name: 'Normal User',
                email: 'user@example.com',
                educationStage: 'junior_high',
                enrollmentYear: 2024,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'newUserPassword123', currentPassword: 'secret1' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);

            expect(response.status).toBe(200);
            const updateCall = mocks.mockPrismaUser.update.mock.calls[0][0];
            expect(updateCall.data.password).toBe('hashed_newUserPassword123');
        });

        it('用户修改密码成功后应该解除该账号的登录失败锁定', async () => {
            const { loginAccountLimiter } = await import('@/lib/rate-limit');
            const email = 'user@example.com';
            loginAccountLimiter.reset(email);
            for (let i = 0; i < 5; i += 1) {
                loginAccountLimiter.hit(email);
            }
            expect(loginAccountLimiter.retryAfter(email)).toBeGreaterThan(0);

            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: {
                    email,
                    name: 'Normal User',
                    role: 'user',
                },
                expires: '2025-12-31',
            });

            mocks.mockPrismaUser.update.mockResolvedValue({
                name: 'Normal User',
                email,
                educationStage: 'junior_high',
                enrollmentYear: 2024,
            });

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ password: 'newUserPassword456', currentPassword: 'secret1' }),
                headers: { 'Content-Type': 'application/json' },
            });

            const response = await PATCH(request);

            expect(response.status).toBe(200);
            expect(loginAccountLimiter.retryAfter(email)).toBe(0);
        });
    });

    describe('管理员特有功能', () => {
        it('带用户 ID 的 session 更新资料时按 ID 定位账号', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: {
                    id: 'user-1',
                    email: 'old@example.com',
                    name: 'User',
                    role: 'user',
                },
                expires: '2025-12-31',
            });
            mocks.mockPrismaUser.update.mockResolvedValue({
                id: 'user-1',
                name: 'New User',
                email: 'new@example.com',
            });

            await PATCH(new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ email: 'new@example.com', name: 'New User' }),
                headers: { 'Content-Type': 'application/json' },
            }));

            expect(mocks.mockPrismaUser.update.mock.calls[0][0].where).toEqual({ id: 'user-1' });
        });

        it('管理员修改信息时使用的是自己的 session email', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: {
                    email: 'admin@localhost',
                    name: 'Admin',
                    role: 'admin',
                },
                expires: '2025-12-31',
            });

            const updatedUser = {
                name: 'Admin Updated',
                email: 'admin@localhost',
                educationStage: 'junior_high',
                enrollmentYear: 2025,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ name: 'Admin Updated' }),
                headers: { 'Content-Type': 'application/json' },
            });

            await PATCH(request);

            // 验证更新操作使用了 session 中的 email
            const updateCall = mocks.mockPrismaUser.update.mock.calls[0][0];
            expect(updateCall.where.id).toBe('admin-1');
        });

        it('普通用户修改信息时使用的是自己的 session email', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: {
                    email: 'normaluser@example.com',
                    name: 'Normal User',
                    role: 'user',
                },
                expires: '2025-12-31',
            });

            const updatedUser = {
                name: 'Normal Updated',
                email: 'normaluser@example.com',
                educationStage: 'primary',
                enrollmentYear: 2023,
            };
            mocks.mockPrismaUser.update.mockResolvedValue(updatedUser);

            const request = new Request('http://localhost/api/user', {
                method: 'PATCH',
                body: JSON.stringify({ name: 'Normal Updated' }),
                headers: { 'Content-Type': 'application/json' },
            });

            await PATCH(request);

            // 验证更新操作使用了 session 中的 email（不能修改其他用户）
            const updateCall = mocks.mockPrismaUser.update.mock.calls[0][0];
            expect(updateCall.where.id).toBe('normal-user-1');
        });
    });
    describe('DELETE /api/user', () => {
        const deleteRequest = (body: unknown) => new Request('http://localhost/api/user', {
            method: 'DELETE',
            body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json' },
        });

        it('管理员输入正确密码后删除自己的账号', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...defaultDbUser, role: 'admin', password: 'hashed_secret1' });
            mocks.mockPrismaUser.delete.mockResolvedValue({ id: 'user-1' });

            const response = await DELETE(deleteRequest({ password: 'secret1', confirmEmail: 'test@example.com' }));

            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ success: true });
            expect(mocks.mockPrismaUser.delete).toHaveBeenCalledWith({ where: { id: 'user-1' } });
            // 删除成功后通知 AI 账户实现清理外部账户
            expect(mocks.notifyAiAccountUsersDeleted).toHaveBeenCalledWith(['user-1']);
        });

        it('学生账号不能自助注销', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...defaultDbUser, password: 'hashed_secret1' });

            const response = await DELETE(deleteRequest({ password: 'secret1', confirmEmail: 'test@example.com' }));

            expect(response.status).toBe(403);
            expect(mocks.mockPrismaUser.delete).not.toHaveBeenCalled();
        });

        it('二次确认账号不一致时返回 400，不校验密码也不删除账号', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...defaultDbUser, role: 'admin', password: 'hashed_secret1' });

            const response = await DELETE(deleteRequest({ password: 'secret1', confirmEmail: 'other@example.com' }));

            expect(response.status).toBe(400);
            expect((await response.json()).message).toBe('Account confirmation does not match');
            expect(mocks.mockPrismaUser.delete).not.toHaveBeenCalled();
            expect(mocks.notifyAiAccountUsersDeleted).not.toHaveBeenCalled();
        });

        it('二次确认可用用户名（大小写不敏感）', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...defaultDbUser, role: 'admin', password: 'hashed_secret1' });
            mocks.mockPrismaUser.delete.mockResolvedValue({ id: 'user-1' });

            const response = await DELETE(deleteRequest({ password: 'secret1', confirmEmail: 'TEST USER' }));

            expect(response.status).toBe(200);
            expect(mocks.mockPrismaUser.delete).toHaveBeenCalledWith({ where: { id: 'user-1' } });
        });

        it('管理员密码错误时返回 400，不删除账号', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...defaultDbUser, role: 'admin', password: 'hashed_secret1' });

            const response = await DELETE(deleteRequest({ password: 'wrong', confirmEmail: 'test@example.com' }));

            expect(response.status).toBe(400);
            expect((await response.json()).message).toBe('Incorrect password');
            expect(mocks.mockPrismaUser.delete).not.toHaveBeenCalled();
            expect(mocks.notifyAiAccountUsersDeleted).not.toHaveBeenCalled();
        });

        it('管理员未提供密码时返回校验错误', async () => {
            mocks.mockPrismaUser.findUnique.mockResolvedValue({ ...defaultDbUser, role: 'admin', password: 'hashed_secret1' });

            const response = await DELETE(deleteRequest({ confirmEmail: 'test@example.com' }));

            expect(response.status).toBe(400);
            expect(mocks.mockPrismaUser.delete).not.toHaveBeenCalled();
        });

        it('view-as 模式下禁止注销目标账号', async () => {
            const { getServerSession } = await import('next-auth');
            vi.mocked(getServerSession).mockResolvedValue({
                user: { id: 'admin-1', email: 'admin@localhost', name: 'Admin', role: 'admin' },
                expires: '2099-01-01',
            });
            mocks.cookieValue = 'child-1';

            const response = await DELETE(deleteRequest({ password: 'childsecret', confirmEmail: 'child@example.com' }));

            expect(response.status).toBe(403);
            expect(mocks.mockPrismaUser.delete).not.toHaveBeenCalled();
        });
    });
});
