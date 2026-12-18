import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    mediaRefIndex: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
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

import { canAccessMediaRefIndexed, cleanupOrphanMediaRefs } from "@/lib/media/lifecycle";

const SAMPLE_REF = `media:${"a".repeat(64)}.png`;
const SHARED_REF = `media:${"b".repeat(64)}.png`;

describe("Media object lifecycle & indexed access (#241)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.subject.findMany.mockResolvedValue([]);
        mocks.notebookShare.findMany.mockResolvedValue([]);
        mocks.mediaRefIndex.deleteMany.mockResolvedValue({ count: 1 });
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

    it("denies unauthorized user via MediaRefIndex without falling back to 5-table scan", async () => {
        mocks.mediaRefIndex.findMany.mockResolvedValueOnce([{ userId: "other-user", subjectId: "sub-other" }]);

        const allowed = await canAccessMediaRefIndexed("user-1", SAMPLE_REF);
        expect(allowed).toBe(false);
        expect(mocks.errorItem.findFirst).not.toHaveBeenCalled();
    });

    it("deletes unreferenced external media objects and preserves still-referenced objects", async () => {
        mocks.errorItem.findFirst.mockImplementation(async (args: { where: { OR: Record<string, string>[] } }) => {
            const target = args.where.OR[0].originalImageUrl;
            return target === SHARED_REF ? { id: "still-used" } : null;
        });
        mocks.examQuestion.findFirst.mockResolvedValue(null);
        mocks.examAnswerSheet.findFirst.mockResolvedValue(null);
        mocks.examAnswerCrop.findFirst.mockResolvedValue(null);
        mocks.practiceRecord.findFirst.mockResolvedValue(null);

        const deleted = await cleanupOrphanMediaRefs([SAMPLE_REF, SHARED_REF, "data:image/png;base64,abc", null]);

        expect(deleted).toEqual([SAMPLE_REF]);
        expect(mocks.storageDelete).toHaveBeenCalledTimes(1);
        expect(mocks.storageDelete).toHaveBeenCalledWith(SAMPLE_REF);
        expect(mocks.mediaRefIndex.deleteMany).toHaveBeenCalledWith({ where: { mediaRef: SAMPLE_REF } });
    });
});
