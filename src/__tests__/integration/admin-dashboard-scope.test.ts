/**
 * /api/admin/dashboard 集成测试
 * 管理员「以某用户身份查看」时，看板统计只覆盖当前选中的学生；退出后恢复全站口径。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    cookieValue: undefined as string | undefined,
    cookieStore: {
        get: vi.fn(),
        set: vi.fn(),
        delete: vi.fn(),
    },
    userFindUnique: vi.fn(),
    userCount: vi.fn(),
    userFindMany: vi.fn(),
    errorItemCount: vi.fn(),
    practiceRecordCount: vi.fn(),
    subjectCount: vi.fn(),
    subjectFindMany: vi.fn(),
    errorItemGroupBy: vi.fn(),
    countByMasteryStatus: vi.fn(),
    session: { user: { id: 'admin-1', email: 'admin@example.com', name: 'Admin', role: 'admin' }, expires: '2099-01-01' },
}));

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => mocks.cookieStore) }));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/eula/server', () => ({ isEulaPending: vi.fn(() => false) }));
vi.mock('@/lib/logger', () => ({
    createLogger: () => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }),
}));
vi.mock('@/lib/config', () => ({ getAppTimeZone: vi.fn(() => 'Asia/Shanghai') }));
vi.mock('@/lib/mastery', () => ({ countByMasteryStatus: mocks.countByMasteryStatus }));
vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: { findUnique: mocks.userFindUnique, count: mocks.userCount, findMany: mocks.userFindMany },
        errorItem: { count: mocks.errorItemCount, groupBy: mocks.errorItemGroupBy },
        practiceRecord: { count: mocks.practiceRecordCount },
        subject: { count: mocks.subjectCount, findMany: mocks.subjectFindMany },
    },
}));

import { GET } from '@/app/api/admin/dashboard/route';

const adminRow = { id: 'admin-1', email: 'admin@example.com', name: 'Admin', role: 'admin', isActive: true };
const childRow = { id: 'child-1', email: 'child@example.com', name: 'Child', role: 'user', isActive: true };

function arrangeRows() {
    mocks.userCount.mockResolvedValue(2);
    mocks.errorItemCount.mockResolvedValue(9);
    mocks.practiceRecordCount.mockResolvedValue(4);
    mocks.subjectCount.mockResolvedValue(3);
    mocks.userFindMany.mockResolvedValue([]);
    mocks.subjectFindMany.mockResolvedValue([]);
    mocks.errorItemGroupBy.mockImplementation(({ by }) => {
        if (by.includes('masteryLevel')) return Promise.resolve([]);
        if (by.includes('userId')) return Promise.resolve([]);
        return Promise.resolve([]);
    });
    mocks.countByMasteryStatus.mockResolvedValue({ new: 1, reviewing: 2, mastered: 3 });
}

describe('/api/admin/dashboard 按查看目标统计', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.cookieValue = undefined;
        mocks.cookieStore.get.mockImplementation(() => mocks.cookieValue ? { value: mocks.cookieValue } : undefined);
        mocks.userFindUnique.mockImplementation(({ where }) => {
            if (where.id === 'admin-1') return Promise.resolve(adminRow);
            if (where.id === 'child-1') return Promise.resolve(childRow);
            return Promise.resolve(null);
        });
        arrangeRows();
    });

    it('未限定查看时按全站统计', async () => {
        const response = await GET(new Request('http://localhost/api/admin/dashboard'));
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.overview.totalUsers).toBe(2);
        expect(mocks.userCount).toHaveBeenCalled();
        expect(mocks.errorItemCount).toHaveBeenCalledWith({ where: {} });
        expect(mocks.practiceRecordCount).toHaveBeenCalledWith({ where: {} });
        expect(mocks.subjectCount).toHaveBeenCalledWith({ where: {} });
        expect(mocks.countByMasteryStatus).toHaveBeenCalledWith({});
    });

    it('以学生身份查看时只统计该学生', async () => {
        mocks.cookieValue = 'child-1';

        const response = await GET(new Request('http://localhost/api/admin/dashboard'));
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.overview.totalUsers).toBe(1);
        expect(mocks.userCount).not.toHaveBeenCalled();
        expect(mocks.errorItemCount).toHaveBeenCalledWith({ where: { userId: 'child-1' } });
        expect(mocks.practiceRecordCount).toHaveBeenCalledWith({ where: { userId: 'child-1' } });
        expect(mocks.subjectCount).toHaveBeenCalledWith({ where: { userId: 'child-1' } });
        expect(mocks.userFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'child-1' } }));
        expect(mocks.subjectFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'child-1' } }));
        expect(mocks.errorItemGroupBy).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ userId: 'child-1' }) }));
        expect(mocks.countByMasteryStatus).toHaveBeenCalledWith({ userId: 'child-1' });
    });
});

describe('/api/admin/dashboard 跨孩子聚合指标', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.cookieValue = undefined;
        mocks.cookieStore.get.mockImplementation(() => mocks.cookieValue ? { value: mocks.cookieValue } : undefined);
        mocks.userFindUnique.mockImplementation(({ where }) => {
            if (where.id === 'admin-1') return Promise.resolve(adminRow);
            if (where.id === 'child-1') return Promise.resolve(childRow);
            return Promise.resolve(null);
        });
        arrangeRows();
    });

    it('用户列表返回每个孩子的近 7 天新增、掌握率与待复习数', async () => {
        mocks.userFindMany.mockResolvedValue([{
            ...childRow,
            createdAt: new Date('2026-11-01T00:00:00Z'),
            educationStage: 'junior_high',
            enrollmentYear: 2025,
            _count: { errorItems: 10, practiceRecords: 4, subjects: 2 },
        }]);
        mocks.errorItemGroupBy.mockImplementation(({ by }) => {
            if (by.includes('masteryLevel')) {
                return Promise.resolve([
                    { userId: 'child-1', masteryLevel: 0, _count: { id: 3 } },
                    { userId: 'child-1', masteryLevel: 1, _count: { id: 2 } },
                    { userId: 'child-1', masteryLevel: 2, _count: { id: 5 } },
                ]);
            }
            if (by.includes('userId')) return Promise.resolve([{ userId: 'child-1', _count: { id: 4 } }]);
            return Promise.resolve([]);
        });

        const response = await GET(new Request('http://localhost/api/admin/dashboard'));
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.userStats).toEqual([expect.objectContaining({
            id: 'child-1',
            errorCount: 10,
            recentErrorCount: 4,
            masteryRate: 50,
            dueReviewCount: 3,
        })]);
    });

    it('以学生身份查看时聚合查询同样收窄到该学生', async () => {
        mocks.cookieValue = 'child-1';
        mocks.userFindMany.mockResolvedValue([{
            ...childRow,
            createdAt: new Date('2026-11-01T00:00:00Z'),
            educationStage: 'junior_high',
            enrollmentYear: 2025,
            _count: { errorItems: 10, practiceRecords: 4, subjects: 2 },
        }]);

        await GET(new Request('http://localhost/api/admin/dashboard'));

        expect(mocks.errorItemGroupBy).toHaveBeenCalledWith(expect.objectContaining({
            by: ['userId'],
            where: expect.objectContaining({ userId: 'child-1' }),
        }));
        expect(mocks.errorItemGroupBy).toHaveBeenCalledWith(expect.objectContaining({
            by: ['userId', 'masteryLevel'],
            where: { userId: 'child-1' },
        }));
    });
});
