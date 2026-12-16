/**
 * /api/question-types 集成测试：自定义题型的增删改查、key 分配与名称冲突。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    user: { findUnique: vi.fn() },
    customQuestionType: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        aggregate: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
    },
    session: { user: { id: 'user-1', email: 'user@example.com', role: 'user' }, expires: '2099-01-01' } as
        { user: { id: string; email: string; role: string }; expires: string } | null,
}));

vi.mock('@/lib/prisma', () => ({ prisma: { user: mocks.user, customQuestionType: mocks.customQuestionType } }));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import { GET, POST } from '@/app/api/question-types/route';
import { DELETE, PATCH } from '@/app/api/question-types/[id]/route';

function post(body: unknown) {
    return POST(new Request('http://localhost/api/question-types', { method: 'POST', body: JSON.stringify(body) }));
}

function patch(id: string, body: unknown) {
    return PATCH(new Request(`http://localhost/api/question-types/${id}`, { method: 'PATCH', body: JSON.stringify(body) }), {
        params: Promise.resolve({ id }),
    });
}

function remove(id: string) {
    return DELETE(new Request(`http://localhost/api/question-types/${id}`, { method: 'DELETE' }), {
        params: Promise.resolve({ id }),
    });
}

const stored = {
    id: 'type-1', userId: 'user-1', key: 'custom_1', nameZh: '七选五', nameEn: 'Seven Choose Five',
    subjectKey: 'english', instructions: '从 A~G 中选五个填入 1~5。', order: 0, isActive: true,
    createdAt: new Date(), updatedAt: new Date(),
};

describe('/api/question-types', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.session = { user: { id: 'user-1', email: 'user@example.com', role: 'user' }, expires: '2099-01-01' };
        mocks.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com', role: 'user', isActive: true });
        mocks.customQuestionType.findMany.mockResolvedValue([]);
        mocks.customQuestionType.aggregate.mockResolvedValue({ _max: { order: null } });
        mocks.customQuestionType.create.mockResolvedValue(stored);
        mocks.customQuestionType.update.mockResolvedValue(stored);
        mocks.customQuestionType.delete.mockResolvedValue(stored);
    });

    it('列出当前用户全部题型（含停用项）', async () => {
        mocks.customQuestionType.findMany.mockResolvedValue([stored]);
        const response = await GET(new Request('http://localhost/api/question-types'));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual([JSON.parse(JSON.stringify(stored))]);
        expect(mocks.customQuestionType.findMany).toHaveBeenCalledWith({
            where: { userId: 'user-1' },
            orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
            select: { id: true, key: true, nameZh: true, nameEn: true, subjectKey: true, instructions: true, isActive: true },
        });
    });

    it('新建题型分配 custom_1 key 并写入名称、英文名与说明', async () => {
        const response = await post({ nameZh: '七选五', nameEn: 'Seven Choose Five', subjectKey: 'english', instructions: '从 A~G 中选五个填入 1~5。' });
        expect(response.status).toBe(201);
        expect(mocks.customQuestionType.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                userId: 'user-1', key: 'custom_1', nameZh: '七选五', nameEn: 'Seven Choose Five',
                subjectKey: 'english', instructions: '从 A~G 中选五个填入 1~5。', isActive: true, order: 0,
            }),
        });
    });

    it('名称冲突时返回 400，不写入', async () => {
        mocks.customQuestionType.findMany.mockResolvedValue([{ nameZh: '七选五', nameEn: null }]);
        const response = await post({ nameZh: '七选五' });
        expect(response.status).toBe(400);
        expect(mocks.customQuestionType.create).not.toHaveBeenCalled();
    });

    it('拒绝空名称或超长说明', async () => {
        expect((await post({ nameZh: '' })).status).toBe(400);
        expect((await post({ nameZh: '七选五', instructions: 'x'.repeat(2001) })).status).toBe(400);
        expect((await post({ nameZh: '七选五', subjectKey: 'invalid_subject' })).status).toBe(400);
    });

    it('更新本人题型；修改名称时检查冲突', async () => {
        mocks.customQuestionType.findUnique.mockResolvedValue(stored);
        const response = await patch('type-1', { nameZh: '七选五（新）', subjectKey: null, isActive: false });
        expect(response.status).toBe(200);
        expect(mocks.customQuestionType.update).toHaveBeenCalledWith({
            where: { id: 'type-1' },
            data: expect.objectContaining({ nameZh: '七选五（新）', subjectKey: null, isActive: false }),
        });
    });

    it('不能修改其他用户的题型', async () => {
        mocks.customQuestionType.findUnique.mockResolvedValue({ ...stored, userId: 'user-2' });
        expect((await patch('type-1', { nameZh: '改名' })).status).toBe(404);
        expect(mocks.customQuestionType.update).not.toHaveBeenCalled();
    });

    it('删除本人题型；其他用户的题型返回 404', async () => {
        mocks.customQuestionType.findUnique.mockResolvedValue(stored);
        expect((await remove('type-1')).status).toBe(200);
        expect(mocks.customQuestionType.delete).toHaveBeenCalledWith({ where: { id: 'type-1' } });

        mocks.customQuestionType.findUnique.mockResolvedValue({ ...stored, userId: 'user-2' });
        expect((await remove('type-1')).status).toBe(404);
    });

    it('未登录时返回 401', async () => {
        mocks.session = null;
        expect((await post({ nameZh: '七选五' })).status).toBe(401);
    });
});
