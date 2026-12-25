import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    mediaRefIndex: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() },
    errorItem: { findFirst: vi.fn() },
    examQuestion: { findFirst: vi.fn() },
    examAnswerSheet: { findFirst: vi.fn() },
    examAnswerCrop: { findFirst: vi.fn() },
    practiceRecord: { findFirst: vi.fn() },
    subject: { findMany: vi.fn() },
    notebookShare: { findMany: vi.fn() },
    storageDelete: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    prisma: {
        mediaRefIndex: mocks.mediaRefIndex,
        errorItem: mocks.errorItem,
        examQuestion: mocks.examQuestion,
        examAnswerSheet: mocks.examAnswerSheet,
        examAnswerCrop: mocks.examAnswerCrop,
        practiceRecord: mocks.practiceRecord,
        subject: mocks.subject,
        notebookShare: mocks.notebookShare,
    },
}));

vi.mock("@/lib/media/storage", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/media/storage")>();
    return {
        ...actual,
        getMediaStorage: () => ({
            kind: "s3" as const,
            put: vi.fn(),
            get: vi.fn(),
            getSignedReadUrl: vi.fn(),
            exists: vi.fn(),
            delete: mocks.storageDelete,
        }),
    };
});

import {
    canAccessMediaRefIndexed,
    cleanupOrphanMediaRefs,
    deleteEntityMediaRefs,
    syncEntityMediaRefs,
    updateErrorItemsMediaRefSubject,
} from "@/lib/media/lifecycle";

const SAMPLE_REF = `media:${"a".repeat(64)}.png`;
const SHARED_REF = `media:${"b".repeat(64)}.png`;

describe("Media object lifecycle & indexed access (#241, #374)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.subject.findMany.mockResolvedValue([]);
        mocks.notebookShare.findMany.mockResolvedValue([]);
        mocks.mediaRefIndex.deleteMany.mockResolvedValue({ count: 1 });
        mocks.mediaRefIndex.updateMany.mockResolvedValue({ count: 1 });
        mocks.mediaRefIndex.upsert.mockResolvedValue({});
        mocks.errorItem.findFirst.mockResolvedValue(null);
        mocks.examQuestion.findFirst.mockResolvedValue(null);
        mocks.examAnswerSheet.findFirst.mockResolvedValue(null);
        mocks.examAnswerCrop.findFirst.mockResolvedValue(null);
        mocks.practiceRecord.findFirst.mockResolvedValue(null);
    });

    it("authorizes media access via MediaRefIndex without scanning the 5 business tables", async () => {
        mocks.mediaRefIndex.findMany.mockResolvedValueOnce([{ userId: "user-1", subjectId: "sub-1" }]);

        const allowed = await canAccessMediaRefIndexed("user-1", SAMPLE_REF);
        expect(allowed).toBe(true);
        expect(mocks.errorItem.findFirst).not.toHaveBeenCalled();
        expect(mocks.examQuestion.findFirst).not.toHaveBeenCalled();
        expect(mocks.examAnswerSheet.findFirst).not.toHaveBeenCalled();
        expect(mocks.examAnswerCrop.findFirst).not.toHaveBeenCalled();
        expect(mocks.practiceRecord.findFirst).not.toHaveBeenCalled();
    });

    it("falls back to 5-table check and backfills index when another user indexed the same content-addressed ref (cross-user dedup)", async () => {
        // 用户 A 已写入索引，用户 B 也上传了相同 sha256 图片但尚未入索引
        mocks.mediaRefIndex.findMany.mockResolvedValueOnce([{ userId: "user-a", subjectId: "sub-a" }]);
        mocks.errorItem.findFirst.mockResolvedValueOnce({ id: "item-b", userId: "user-b", subjectId: "sub-b" });

        const allowed = await canAccessMediaRefIndexed("user-b", SAMPLE_REF);
        expect(allowed).toBe(true);
        expect(mocks.mediaRefIndex.upsert).toHaveBeenCalledWith(expect.objectContaining({
            create: expect.objectContaining({
                mediaRef: SAMPLE_REF,
                userId: "user-b",
                subjectId: "sub-b",
                entity: "error_item",
                entityId: "item-b",
            }),
        }));
    });

    it("denies unauthorized user when neither MediaRefIndex nor 5 business tables grant access", async () => {
        mocks.mediaRefIndex.findMany.mockResolvedValueOnce([{ userId: "other-user", subjectId: "sub-other" }]);

        const allowed = await canAccessMediaRefIndexed("user-1", SAMPLE_REF);
        expect(allowed).toBe(false);
        expect(mocks.errorItem.findFirst).toHaveBeenCalledTimes(1);
    });

    it("syncEntityMediaRefs removes stale replaced/deleted media refs and upserts active refs with updated subjectId", async () => {
        await syncEntityMediaRefs({
            entity: "error_item",
            entityId: "item-1",
            userId: "user-1",
            subjectId: "private-sub",
            mediaRefs: [SHARED_REF, "data:image/png;base64,inline", null],
        });

        expect(mocks.mediaRefIndex.deleteMany).toHaveBeenCalledWith({
            where: { entity: "error_item", entityId: "item-1", mediaRef: { notIn: [SHARED_REF] } },
        });
        expect(mocks.mediaRefIndex.upsert).toHaveBeenCalledWith(expect.objectContaining({
            update: { userId: "user-1", subjectId: "private-sub" },
        }));
    });

    it("updateErrorItemsMediaRefSubject and deleteEntityMediaRefs maintain index on batch move/delete", async () => {
        await updateErrorItemsMediaRefSubject(["item-1", "item-2"], "private-sub");
        expect(mocks.mediaRefIndex.updateMany).toHaveBeenCalledWith({
            where: { entity: "error_item", entityId: { in: ["item-1", "item-2"] } },
            data: { subjectId: "private-sub" },
        });

        await deleteEntityMediaRefs("exam_question", ["q-1"]);
        expect(mocks.mediaRefIndex.deleteMany).toHaveBeenCalledWith({
            where: { entity: "exam_question", entityId: { in: ["q-1"] } },
        });
    });

    it("deletes unreferenced external media objects and preserves still-referenced objects", async () => {
        mocks.errorItem.findFirst.mockImplementation(async (args: { where: { OR: Record<string, string>[] } }) => {
            const target = args.where.OR[0].originalImageUrl;
            return target === SHARED_REF ? { id: "still-used" } : null;
        });

        const deleted = await cleanupOrphanMediaRefs([SAMPLE_REF, SHARED_REF, "data:image/png;base64,abc", null]);

        expect(deleted).toEqual([SAMPLE_REF]);
        expect(mocks.storageDelete).toHaveBeenCalledTimes(1);
        expect(mocks.storageDelete).toHaveBeenCalledWith(SAMPLE_REF);
        expect(mocks.mediaRefIndex.deleteMany).toHaveBeenCalledWith({ where: { mediaRef: SAMPLE_REF } });
    });
});
