/**
 * /api/exams/:id/answer-sheets 试卷拍照批改上传 API 集成测试
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => {
    const tx = {
        examAnswerSheet: { deleteMany: vi.fn(), create: vi.fn() },
        examAnswerCrop: { deleteMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn() },
    };
    return {
        tx,
        user: { findUnique: vi.fn() },
        examPaper: { findUnique: vi.fn() },
        examQuestion: { findMany: vi.fn() },
        examAnswerSheet: { findUnique: vi.fn(), delete: vi.fn() },
        transaction: vi.fn(async (arg: (client: typeof tx) => Promise<unknown>) => arg(tx)),
        session: { user: { email: 'user@example.com' }, expires: '2099-01-01' },
    };
});

vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.user,
        examPaper: mocks.examPaper,
        examQuestion: mocks.examQuestion,
        examAnswerSheet: mocks.examAnswerSheet,
        $transaction: mocks.transaction,
    },
}));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import { POST, PATCH, DELETE } from '@/app/api/exams/[id]/answer-sheets/route';

const json = (url: string, method: string, body: object) => new Request(url, {
    method,
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
});
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const sheetImage = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const cropImage = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const corners = {
    topLeft: { x: 0.1, y: 0.1 },
    topRight: { x: 0.2, y: 0.1 },
    bottomRight: { x: 0.2, y: 0.2 },
    bottomLeft: { x: 0.1, y: 0.2 },
};
const sheetBody = {
    page: 1,
    image: sheetImage,
    width: 1600,
    height: 1200,
    anchors: [{ questionId: 'q1', corners, moduleCount: 21 }],
    crops: [{ questionId: 'q1', image: cropImage, source: 'qr' }],
};

describe('/api/exams/:id/answer-sheets', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.user.findUnique.mockResolvedValue({ id: 'user-1' });
        mocks.examPaper.findUnique.mockResolvedValue({ userId: 'user-1' });
        mocks.examQuestion.findMany.mockResolvedValue([{ id: 'q1' }]);
        mocks.tx.examAnswerCrop.findMany.mockResolvedValue([]);
        mocks.tx.examAnswerSheet.create.mockResolvedValue({ id: 'sheet-1', page: 1, width: 1600, height: 1200, crops: [{ id: 'crop-1', questionId: 'q1', source: 'qr' }] });
        mocks.examAnswerSheet.findUnique.mockResolvedValue({ id: 'sheet-1', paperId: 'p1', paper: { userId: 'user-1' } });
    });

    it('上传作答照片：同一页替换旧照片，写入二维码锚点与切图', async () => {
        const response = await POST(json('http://localhost/api/exams/p1/answer-sheets', 'POST', sheetBody), params('p1'));

        expect(response.status).toBe(201);
        expect(mocks.tx.examAnswerSheet.deleteMany).toHaveBeenCalledWith({ where: { paperId: 'p1', page: 1 } });
        const created = mocks.tx.examAnswerSheet.create.mock.calls[0][0].data;
        expect(created).toMatchObject({ paperId: 'p1', userId: 'user-1', page: 1, image: sheetImage, width: 1600, height: 1200 });
        expect(JSON.parse(created.anchors)).toEqual([{ questionId: 'q1', corners, moduleCount: 21 }]);
        expect(created.crops.create).toEqual([{ questionId: 'q1', image: cropImage, source: 'qr' }]);
    });

    it('重传同一页时只给图片变化的题分配新标识', async () => {
        const createdAt = new Date();
        mocks.examQuestion.findMany.mockResolvedValue([{ id: 'q1' }, { id: 'q2' }]);
        mocks.tx.examAnswerCrop.findMany.mockResolvedValue([
            { id: 'c1', questionId: 'q1', image: cropImage, createdAt },
            { id: 'c2', questionId: 'q2', image: 'old', createdAt },
        ]);
        const response = await POST(json('http://localhost/api/exams/p1/answer-sheets', 'POST', {
            ...sheetBody, crops: [...sheetBody.crops, { ...sheetBody.crops[0], questionId: 'q2' }],
        }), params('p1'));
        expect(response.status).toBe(201);
        const crops = mocks.tx.examAnswerSheet.create.mock.calls[0][0].data.crops.create;
        expect(crops[0]).toMatchObject({ id: 'c1', createdAt });
        expect(crops[1]).not.toHaveProperty('id');
    });

    it('切图或锚点引用其他试卷的题目时拒绝', async () => {
        mocks.examQuestion.findMany.mockResolvedValue([]);
        const response = await POST(json('http://localhost/api/exams/p1/answer-sheets', 'POST', sheetBody), params('p1'));
        expect(response.status).toBe(400);
        expect(mocks.tx.examAnswerSheet.create).not.toHaveBeenCalled();
    });

    it('人工框选修正：按题目覆盖该页切图', async () => {
        mocks.tx.examAnswerCrop.findMany.mockResolvedValue([{ id: 'crop-2', questionId: 'q1', source: 'manual' }]);
        const response = await PATCH(json('http://localhost/api/exams/p1/answer-sheets', 'PATCH', {
            sheetId: 'sheet-1',
            crops: [{ questionId: 'q1', image: cropImage, source: 'manual' }],
        }), params('p1'));

        expect(response.status).toBe(200);
        expect(mocks.tx.examAnswerCrop.deleteMany).toHaveBeenCalledWith({ where: { sheetId: 'sheet-1', questionId: { in: ['q1'] } } });
        expect(mocks.tx.examAnswerCrop.createMany.mock.calls[0][0].data).toEqual([
            { sheetId: 'sheet-1', questionId: 'q1', image: cropImage, source: 'manual' },
        ]);
    });

    it('删除照片页；照片不属于本卷或本用户时返回 404', async () => {
        const deleted = await DELETE(new Request('http://localhost/api/exams/p1/answer-sheets?sheetId=sheet-1', { method: 'DELETE' }), params('p1'));
        expect(deleted.status).toBe(200);
        expect(mocks.examAnswerSheet.delete).toHaveBeenCalledWith({ where: { id: 'sheet-1' } });

        mocks.examAnswerSheet.findUnique.mockResolvedValue({ id: 'sheet-1', paperId: 'p2', paper: { userId: 'user-1' } });
        const missing = await DELETE(new Request('http://localhost/api/exams/p1/answer-sheets?sheetId=sheet-1', { method: 'DELETE' }), params('p1'));
        expect(missing.status).toBe(404);
    });

    it('无效数据 URI 或缺失 sheetId 时返回 400', async () => {
        const badImage = await POST(json('http://localhost/api/exams/p1/answer-sheets', 'POST', { ...sheetBody, image: 'not-an-image' }), params('p1'));
        expect(badImage.status).toBe(400);
        const missingSheet = await DELETE(new Request('http://localhost/api/exams/p1/answer-sheets', { method: 'DELETE' }), params('p1'));
        expect(missingSheet.status).toBe(400);
    });

    it('请求体超过 25MB 或单页切图超过 100 张时返回 400', async () => {
        const oversized = new Request('http://localhost/api/exams/p1/answer-sheets', {
            method: 'POST',
            body: '{}',
            headers: { 'Content-Type': 'application/json', 'Content-Length': String(26 * 1024 * 1024) },
        });
        const oversizedPost = await POST(oversized, params('p1'));
        expect(oversizedPost.status).toBe(400);
        expect(mocks.tx.examAnswerSheet.create).not.toHaveBeenCalled();

        const oversizedPatch = await PATCH(new Request('http://localhost/api/exams/p1/answer-sheets', {
            method: 'PATCH',
            body: '{}',
            headers: { 'Content-Type': 'application/json', 'Content-Length': String(26 * 1024 * 1024) },
        }), params('p1'));
        expect(oversizedPatch.status).toBe(400);

        const crops = Array.from({ length: 101 }, () => ({ questionId: 'q1', image: cropImage, source: 'qr' }));
        const tooMany = await POST(json('http://localhost/api/exams/p1/answer-sheets', 'POST', { ...sheetBody, crops }), params('p1'));
        expect(tooMany.status).toBe(400);
        expect(mocks.tx.examAnswerSheet.create).not.toHaveBeenCalled();
    });
});
