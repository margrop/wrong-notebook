// @vitest-environment node
/**
 * MediaStorage S3 全链路集成测试（真实临时 SQLite + 内存版 mock S3）：
 * - 错题新建/换图自动存档压缩并写入 media: 引用，重复图片去重
 * - GET /api/error-items/[id]/image 返回 302 签名 URL，无权限用户返回 404
 * - GET /api/media/resolve 权限隔离校验
 * - AI 重解、题目导出与 Word 导出（toDocx）均可解析 media: 引用
 * - 全量备份导出（/api/export）还原 data: URL，备份导入（/api/import）在 S3 下转为 media: 引用
 * - 离线迁移脚本 migrateImagesToS3 的 --dry-run、正式迁移与幂等性验证
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaStorage } from "@/lib/media/storage";

const mocks = vi.hoisted(() => ({
    prisma: undefined as PrismaClient | undefined,
    reanswerQuestion: vi.fn(),
    session: {
        user: { id: "owner-1", email: "owner@example.com", role: "user" },
        expires: "2099-01-01",
    },
}));

vi.mock("@/lib/prisma", () => ({ get prisma() { return mocks.prisma; } }));
vi.mock("next-auth", () => ({ getServerSession: vi.fn(async () => mocks.session) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai", () => ({
    getAIService: vi.fn(async () => ({
        reanswerQuestion: mocks.reanswerQuestion,
    })),
}));
vi.mock("@/lib/ai-quota", () => ({
    consumeAiQuota: vi.fn(async () => null),
}));
vi.mock("@/lib/logger", () => ({
    createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/lib/mastery", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/mastery")>()),
    scheduleMasteryEvaluation: vi.fn(),
}));
vi.mock("@/lib/telemetry/events", () => ({
    recordEvent: vi.fn(),
    rowsBucket: () => "1-10",
    trackReanswer: async <T,>(fn: () => Promise<T>) => fn(),
}));

import { POST as CREATE_ERROR } from "@/app/api/error-items/route";
import { GET as GET_IMAGE, PUT as REPLACE_IMAGE } from "@/app/api/error-items/[id]/image/route";
import { POST as REANSWER } from "@/app/api/error-items/[id]/reanswer/route";
import { POST as EXPORT_QUESTIONS } from "@/app/api/error-items/export-questions/route";
import { GET as RESOLVE_MEDIA } from "@/app/api/media/resolve/route";
import { GET as EXPORT_BACKUP } from "@/app/api/export/route";
import { POST as IMPORT_BACKUP } from "@/app/api/import/route";
import {
    MIME_TO_EXT,
    formatMediaRef,
    isMediaRef,
    normalizeAllowedMimeType,
    resetMediaStorageForTest,
    setMediaStorageForTest,
} from "@/lib/media/storage";
import { buildQuestionsDocx } from "@/lib/question-format/to-docx";
import { migrateImagesToS3 } from "../../../scripts/migrate-images-to-s3";

function createInMemoryS3Storage() {
    const objects = new Map<string, { buffer: Buffer; mimeType: string }>();
    let putCount = 0;
    let dedupCount = 0;

    const storage: MediaStorage = {
        kind: "s3",
        async put(buffer, mimeType) {
            const normalized = normalizeAllowedMimeType(mimeType);
            if (!normalized) throw new Error(`Unsupported MIME: ${mimeType}`);
            const ext = MIME_TO_EXT[normalized];
            const hash = createHash("sha256").update(buffer).digest("hex");
            const ref = formatMediaRef(hash, ext);
            if (objects.has(ref)) {
                dedupCount += 1;
                return { ref, bytes: buffer.byteLength, mimeType: normalized, deduplicated: true };
            }
            putCount += 1;
            objects.set(ref, { buffer, mimeType: normalized });
            return { ref, bytes: buffer.byteLength, mimeType: normalized, deduplicated: false };
        },
        async get(ref) {
            return objects.get(ref) ?? null;
        },
        async getSignedReadUrl(ref) {
            return objects.has(ref) ? `https://signed.example.com/${ref}?sig=1` : null;
        },
        async exists(ref) {
            return objects.has(ref);
        },
        async delete(ref) {
            objects.delete(ref);
        },
    };

    return {
        storage,
        objects,
        getStats: () => ({ putCount, dedupCount, size: objects.size }),
    };
}

async function makeRealPngDataUrl(seed: number): Promise<string> {
    const width = 400;
    const height = 240;
    const raw = Buffer.alloc(width * height * 3);
    for (let i = 0; i < raw.length; i += 3) {
        raw[i] = (i + seed * 17) & 255;
        raw[i + 1] = (i * 3 + seed * 31) & 255;
        raw[i + 2] = (i * 5 + seed * 13) & 255;
    }
    const png = await sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
}

let database: PrismaClient;
let directory: string;
let sampleImageA: string;
let sampleImageB: string;

beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), "wrong-notebook-media-s3-test-"));
    const url = `file:${join(directory, "test.db")}`;
    execFileSync(process.execPath, [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"], {
        env: { ...process.env, DATABASE_URL: url },
        stdio: "pipe",
    });
    const { PrismaClient } = await import("@prisma/client");
    database = new PrismaClient({ datasources: { db: { url } } });
    await database.$queryRaw`PRAGMA journal_mode = WAL`;
    await database.$queryRaw`PRAGMA busy_timeout = 30000`;
    mocks.prisma = database;

    sampleImageA = await makeRealPngDataUrl(1);
    sampleImageB = await makeRealPngDataUrl(2);
}, 120000);

beforeEach(async () => {
    resetMediaStorageForTest();
    mocks.reanswerQuestion.mockReset();
    mocks.session = {
        user: { id: "owner-1", email: "owner@example.com", role: "user" },
        expires: "2099-01-01",
    };
    await database.user.deleteMany();
    await database.user.createMany({
        data: [
            { id: "owner-1", email: "owner@example.com", password: "test-only" },
            { id: "stranger-2", email: "stranger@example.com", password: "test-only" },
        ],
    });
    await database.subject.create({
        data: { id: "subj-math", name: "数学", userId: "owner-1" },
    });
});

afterAll(async () => {
    resetMediaStorageForTest();
    await database?.$disconnect();
    if (directory) rmSync(directory, { recursive: true, force: true });
});

describe("MediaStorage S3 全链路集成测试", () => {
    it("新建与换图自动压缩写入 media: 引用、去重生效，GET /image 返回 302 且校验权限", async () => {
        const s3 = createInMemoryS3Storage();
        setMediaStorageForTest(s3.storage);

        // 新建错题携带原图与裁剪配图（使用同一张图触发去重）
        const createRes = await CREATE_ERROR(new Request("http://localhost/api/error-items", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                questionText: "已知 x + 3 = 7，求 x。",
                subjectId: "subj-math",
                knowledgePoints: ["一元一次方程"],
                originalImageUrl: sampleImageA,
                figureImage: sampleImageA,
                hasFigure: true,
                figureSource: "image",
            }),
        }));
        expect(createRes.status).toBe(201);
        const created = await createRes.json();

        const row = await database.errorItem.findUniqueOrThrow({ where: { id: created.id } });
        expect(isMediaRef(row.originalImageUrl)).toBe(true);
        expect(row.figureImage).toBe(row.originalImageUrl);
        expect(s3.getStats().putCount).toBe(1);
        expect(s3.getStats().dedupCount).toBe(1);

        // 所有者请求 GET /api/error-items/[id]/image 返回 302 指向签名 URL
        const imgRes = await GET_IMAGE(
            new Request(`http://localhost/api/error-items/${created.id}/image`),
            { params: Promise.resolve({ id: created.id }) }
        );
        expect(imgRes.status).toBe(302);
        expect(imgRes.headers.get("location")).toBe(`https://signed.example.com/${row.originalImageUrl}?sig=1`);
        expect(imgRes.headers.get("cache-control")).toBe("private, max-age=300");

        // 统一鉴权分发接口 /api/media/resolve 对所有者返回 302
        const resolveRes = await RESOLVE_MEDIA(
            new Request(`http://localhost/api/media/resolve?ref=${encodeURIComponent(row.originalImageUrl)}`)
        );
        expect(resolveRes.status).toBe(302);

        // 无权限用户（非共享成员）返回 404
        mocks.session = {
            user: { id: "stranger-2", email: "stranger@example.com", role: "user" },
            expires: "2099-01-01",
        };
        const deniedImgRes = await GET_IMAGE(
            new Request(`http://localhost/api/error-items/${created.id}/image`),
            { params: Promise.resolve({ id: created.id }) }
        );
        expect(deniedImgRes.status).toBe(404);

        const deniedResolveRes = await RESOLVE_MEDIA(
            new Request(`http://localhost/api/media/resolve?ref=${encodeURIComponent(row.originalImageUrl)}`)
        );
        expect(deniedResolveRes.status).toBe(404);

        // 切回所有者并替换原图
        mocks.session = {
            user: { id: "owner-1", email: "owner@example.com", role: "user" },
            expires: "2099-01-01",
        };
        const replaceRes = await REPLACE_IMAGE(
            new Request(`http://localhost/api/error-items/${created.id}/image`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ imageDataUrl: sampleImageB }),
            }),
            { params: Promise.resolve({ id: created.id }) }
        );
        expect(replaceRes.status).toBe(200);
        const replaceJson = await replaceRes.json();
        // 响应给前端的是鉴权接口路径，不是裸 media: 字符串
        expect(replaceJson.originalImageUrl).toContain(`/api/error-items/${created.id}/image`);

        const updatedRow = await database.errorItem.findUniqueOrThrow({ where: { id: created.id } });
        expect(isMediaRef(updatedRow.originalImageUrl)).toBe(true);
        expect(updatedRow.originalImageUrl).not.toBe(row.originalImageUrl);
    });

    it("AI 重解、题目导出/Word 导出、全量备份导出与导入均可正确处理 media: 引用", async () => {
        const s3 = createInMemoryS3Storage();
        setMediaStorageForTest(s3.storage);

        const createRes = await CREATE_ERROR(new Request("http://localhost/api/error-items", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                questionText: "如图，求三角形面积。",
                answerText: "12",
                analysis: "底乘高除以 2",
                subjectId: "subj-math",
                knowledgePoints: ["三角形面积"],
                originalImageUrl: sampleImageA,
                figureImage: sampleImageA,
                hasFigure: true,
                figureSource: "image",
            }),
        }));
        const created = await createRes.json();

        // 1) AI 重解：应收到还原后的 data: URL
        mocks.reanswerQuestion.mockResolvedValue({ answerText: "新答案 12", analysis: "新解析" });
        const reanswerRes = await REANSWER(
            new Request(`http://localhost/api/error-items/${created.id}/reanswer`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ language: "zh" }),
            }),
            { params: Promise.resolve({ id: created.id }) }
        );
        expect(reanswerRes.status).toBe(200);
        const passedImage = mocks.reanswerQuestion.mock.calls[0]?.[3];
        expect(typeof passedImage).toBe("string");
        expect((passedImage as string).startsWith("data:image/")).toBe(true);

        // 2) 题目导出 + Word 导出（toDocx）：还原出有效 data: 图片并生成合法 docx
        const exportQRes = await EXPORT_QUESTIONS(new Request("http://localhost/api/error-items/export-questions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: [created.id], includeImages: true, includeFigures: true }),
        }));
        expect(exportQRes.status).toBe(200);
        const exportedQFile = await exportQRes.json();
        expect(exportedQFile.questions).toHaveLength(1);
        expect(exportedQFile.questions[0].figureImage).toMatch(/^data:image\//);
        expect(exportedQFile.questions[0].images?.[0]?.dataUrl).toMatch(/^data:image\//);

        const docxBlob = await buildQuestionsDocx(exportedQFile.questions, {
            title: "测试导出",
            includeAnswers: true,
            includeAnalysis: true,
            includeFigures: true,
        });
        expect(docxBlob.size).toBeGreaterThan(1000);

        // 3) 全量备份导出（/api/export）：media: 引用必须还原为自包含 data: URL
        const exportRes = await EXPORT_BACKUP(new Request("http://localhost/api/export"));
        expect(exportRes.status).toBe(200);
        const backupText = await exportRes.text();
        const backupJson = JSON.parse(backupText);
        expect(backupJson.errorItems).toHaveLength(1);
        expect(backupJson.errorItems[0].originalImageUrl).toMatch(/^data:image\//);
        expect(backupJson.errorItems[0].figureImage).toMatch(/^data:image\//);

        // 4) 清空用户错题后在 S3 模式下导入备份：data: 图片应自动转为 media: 引用落库
        await database.errorItem.deleteMany({ where: { userId: "owner-1" } });
        const importRes = await IMPORT_BACKUP(new Request("http://localhost/api/import", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: backupText,
        }));
        expect(importRes.status).toBe(200);

        const importedItems = await database.errorItem.findMany({ where: { userId: "owner-1" } });
        expect(importedItems).toHaveLength(1);
        expect(isMediaRef(importedItems[0].originalImageUrl)).toBe(true);
        expect(isMediaRef(importedItems[0].figureImage)).toBe(true);
    });

    it("离线迁移脚本 migrateImagesToS3 支持 --dry-run、正式迁移且幂等无残留", async () => {
        // 先直接在数据库里写入历史 inline data: 图片
        const item = await database.errorItem.create({
            data: {
                userId: "owner-1",
                subjectId: "subj-math",
                questionText: "历史内联图片题目",
                originalImageUrl: sampleImageA,
                figureImage: sampleImageB,
                figureUploadImage: sampleImageA,
            },
        });
        await database.practiceRecord.create({
            data: {
                userId: "owner-1",
                errorItemId: item.id,
                originalImageUrl: sampleImageA,
                result: "wrong",
            },
        });

        const s3 = createInMemoryS3Storage();
        const logs: string[] = [];

        // 1) --dry-run 只统计不写库、不上传
        const dryStats = await migrateImagesToS3({
            prisma: database,
            dryRun: true,
            batchSize: 2,
            log: (m) => logs.push(m),
        });
        expect(dryStats.migratedRows).toBe(2);
        expect(dryStats.migratedFields).toBe(4);
        expect(s3.getStats().size).toBe(0);

        // 2) 正式迁移：压缩上传并原子更新为 media: 引用
        const runStats = await migrateImagesToS3({
            prisma: database,
            storage: s3.storage,
            dryRun: false,
            batchSize: 2,
            log: (m) => logs.push(m),
        });
        expect(runStats.migratedRows).toBe(2);
        expect(runStats.migratedFields).toBe(4);
        expect(runStats.deduplicatedFields).toBe(2); // sampleImageA 出现 3 次，2 次去重
        expect(s3.getStats().size).toBe(2);

        const updatedItem = await database.errorItem.findUniqueOrThrow({ where: { id: item.id } });
        expect(isMediaRef(updatedItem.originalImageUrl)).toBe(true);
        expect(isMediaRef(updatedItem.figureImage)).toBe(true);
        expect(updatedItem.figureUploadImage).toBe(updatedItem.originalImageUrl);

        // 3) 再次运行幂等，待迁移数为 0
        const secondStats = await migrateImagesToS3({
            prisma: database,
            storage: s3.storage,
            dryRun: false,
            batchSize: 2,
            log: () => undefined,
        });
        expect(secondStats.migratedRows).toBe(0);
        expect(secondStats.migratedFields).toBe(0);
    });
});
