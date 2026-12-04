// @vitest-environment node
/**
 * 管理员标签迁移：回退自定义标签时使用事务内新建的年级节点，且不删除非 default 标签体系。
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
    getServerSession: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ get prisma() { return mocks.prisma; } }));
vi.mock('@/lib/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));
vi.mock('next-auth', () => ({ getServerSession: mocks.getServerSession }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import { POST } from '@/app/api/admin/migrate-tags/route';
import { CNM_TAG_SET } from '@/lib/tags/seed';

const admin = { user: { id: 'admin-1', email: 'admin@localhost', role: 'admin' }, expires: '2099-01-01' };

let database: PrismaClient;
let directory: string;

beforeAll(() => {
    // 只在系统临时目录执行迁移和真实数据库读写。
    directory = mkdtempSync(join(tmpdir(), 'wrong-notebook-migrate-tags-'));
    const url = `file:${join(directory, 'test.db')}`;
    execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
        env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe',
    });
    database = new PrismaClient({ datasources: { db: { url } } });
    mocks.prisma = database;
}, 120000);

beforeEach(async () => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue(admin);
    await database.errorItem.deleteMany();
    await database.knowledgeTag.deleteMany();
    await database.user.deleteMany();
    await database.user.create({
        data: { id: 'admin-1', email: 'admin@localhost', name: 'Admin', role: 'admin', isActive: true, password: 'x' },
    });
    await database.user.create({
        data: { id: 'user-1', email: 'user@localhost', name: 'User', role: 'user', password: 'x' },
    });
});

afterAll(async () => {
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

describe('POST /api/admin/migrate-tags', () => {
    it('旧系统标签不存在时回退为自定义标签，父节点指向事务内新建的年级节点', async () => {
        await database.knowledgeTag.create({
            data: { id: 'old-grade', name: '七年级上', subject: 'math', isSystem: true, tagSet: 'default' },
        });
        await database.knowledgeTag.create({
            data: { id: 'old-leaf', name: '旧知识点', subject: 'math', isSystem: true, tagSet: 'default', parentId: 'old-grade' },
        });
        await database.errorItem.create({
            data: {
                id: 'item-1', userId: 'user-1', originalImageUrl: '', gradeSemester: '七年级上',
                tags: { connect: [{ id: 'old-leaf' }] },
            },
        });

        const response = await POST();
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ success: true, customTagsCreated: 1 });

        const newGrade = await database.knowledgeTag.findFirstOrThrow({
            where: { name: '七年级上', subject: 'math', isSystem: true, tagSet: 'default', parentId: null },
        });
        const custom = await database.knowledgeTag.findFirstOrThrow({
            where: { name: '旧知识点', subject: 'math', isSystem: false, userId: 'admin-1', tagSet: 'default' },
        });
        expect(custom.parentId).toBe(newGrade.id);
        expect(custom.parentId).not.toBe('old-grade');

        const item = await database.errorItem.findUniqueOrThrow({ where: { id: 'item-1' }, include: { tags: true } });
        expect(item.tags.map((tag) => tag.id)).toContain(custom.id);
        expect(await database.knowledgeTag.findUnique({ where: { id: 'old-leaf' } })).toBeNull();
    }, 120000);

    it('并存 cnm 等非默认标签体系时，迁移不删除且保留题目关联', async () => {
        await database.knowledgeTag.create({
            data: { id: 'cnm-grade', name: '七年级上', subject: 'math', isSystem: true, tagSet: CNM_TAG_SET },
        });
        await database.knowledgeTag.create({
            data: {
                id: 'cnm-leaf', name: '有理数加法', subject: 'math', isSystem: true, tagSet: CNM_TAG_SET, parentId: 'cnm-grade',
            },
        });
        await database.errorItem.create({
            data: {
                id: 'item-1', userId: 'user-1', originalImageUrl: '', gradeSemester: '七年级上',
                tags: { connect: [{ id: 'cnm-leaf' }] },
            },
        });

        const response = await POST();
        expect(response.status).toBe(200);

        const cnmLeaf = await database.knowledgeTag.findUniqueOrThrow({ where: { id: 'cnm-leaf' } });
        expect(cnmLeaf).toMatchObject({ tagSet: CNM_TAG_SET, parentId: 'cnm-grade' });
        const item = await database.errorItem.findUniqueOrThrow({ where: { id: 'item-1' }, include: { tags: true } });
        expect(item.tags.map((tag) => tag.id)).toContain('cnm-leaf');

        // 默认体系照常重建，与 cnm 体系的同名年级节点并存
        expect(await database.knowledgeTag.findFirst({
            where: { name: '七年级上', subject: 'math', isSystem: true, tagSet: 'default', parentId: null },
        })).not.toBeNull();
    }, 120000);
});
