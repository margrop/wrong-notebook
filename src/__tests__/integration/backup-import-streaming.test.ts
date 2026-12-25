// @vitest-environment node
/**
 * 备份导入流式限长、异步后台任务、分批短事务与回滚孤儿媒体清理测试
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
    user: { findUnique: vi.fn() },
    session: { user: { id: 'user-1', email: 'user@example.com', role: 'user' }, expires: '2099-01-01' },
    persistBackupMedia: vi.fn(),
    cleanupOrphanMediaRefs: vi.fn(),
    importBackupData: vi.fn(),
    importBackupDataInBatches: vi.fn(),
    importSpeeches: vi.fn(),
    runSerializedTransaction: vi.fn(),
    recordEvent: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
    prisma: {
        user: mocks.user,
    },
}));
vi.mock('next-auth', () => ({ getServerSession: vi.fn(() => Promise.resolve(mocks.session)) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/backup/persist-media', () => ({
    persistBackupMedia: mocks.persistBackupMedia,
}));
vi.mock('@/lib/media/lifecycle', () => ({
    cleanupOrphanMediaRefs: mocks.cleanupOrphanMediaRefs,
}));
vi.mock('@/lib/backup/import-writer', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/backup/import-writer')>();
    return {
        ...actual,
        importBackupData: mocks.importBackupData,
        scheduleImportMasteryEvaluation: vi.fn(),
    };
});
vi.mock('@/lib/backup/import-writer/batched', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/backup/import-writer/batched')>();
    return {
        ...actual,
        importBackupDataInBatches: mocks.importBackupDataInBatches,
    };
});
vi.mock('@/lib/tts/speech-cache', () => ({
    importSpeeches: mocks.importSpeeches,
}));
vi.mock('@/lib/db-write-queue', () => ({
    runSerializedTransaction: mocks.runSerializedTransaction,
}));
vi.mock('@/lib/telemetry/server', () => ({
    recordEvent: mocks.recordEvent,
}));

import { POST } from '@/app/api/import/route';
import { listBackgroundTasks } from '@/lib/background-tasks';

function buildMinimalBackup(errorItemCount = 1) {
    return {
        version: 33,
        exportedAt: new Date().toISOString(),
        user: { id: 'user-1', email: 'user@example.com', name: 'Tester' },
        subjects: [],
        tags: [],
        errorItems: Array.from({ length: errorItemCount }, (_, i) => ({
            id: `item-${i}`,
            userId: 'user-1',
            questionText: `Question ${i}`,
            answerText: `Answer ${i}`,
            analysis: '',
            originalImageUrl: '',
            tags: [],
        })),
        reviewSchedules: [],
        practiceRecords: [],
        examPapers: [],
    };
}

const emptyStats = {
    subjectsCreated: 0,
    notebookSharesCreated: 0,
    notebookSharesUpdated: 0,
    notebookSharesSkipped: 0,
    tagsCreated: 0,
    errorItemsCreated: 1,
    reviewSchedulesCreated: 0,
    examPapersCreated: 0,
    examAnswerSheetsCreated: 0,
    examAnswerCropsCreated: 0,
    preferencesRestored: false,
    practiceRecordsCreated: 0,
    practiceQuestionsCreated: 0,
    tagsLinked: 0,
    duplicateErrorItems: 0,
    ttsSpeechesImported: 0,
    importTasksCreated: 0,
    importBatchesCreated: 0,
    questionBanksCreated: 0,
    bankQuestionsCreated: 0,
    customQuestionTypesCreated: 0,
    extensionsImported: {},
};

describe('POST /api/import streaming, batching & orphan media cleanup', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.user.findUnique.mockResolvedValue({ id: 'user-1', email: 'user@example.com', role: 'user', isActive: true });
        mocks.persistBackupMedia.mockResolvedValue([]);
        mocks.cleanupOrphanMediaRefs.mockResolvedValue([]);
        mocks.importSpeeches.mockResolvedValue(0);
        mocks.recordEvent.mockResolvedValue(undefined);
        mocks.runSerializedTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn({}));
        mocks.importBackupData.mockResolvedValue({ stats: { ...emptyStats }, masteryIds: [] });
        mocks.importBackupDataInBatches.mockResolvedValue({ stats: { ...emptyStats, errorItemsCreated: 55 }, masteryIds: [] });
    });

    it('大备份（>50 题）自动切换分批短事务提交', async () => {
        const req = new Request('http://localhost/api/import', {
            method: 'POST',
            body: JSON.stringify(buildMinimalBackup(55)),
        });

        const res = await POST(req);
        expect(res.status).toBe(200);
        expect(mocks.importBackupDataInBatches).toHaveBeenCalledTimes(1);
        expect(mocks.importBackupData).not.toHaveBeenCalled();
    });

    it('传入 ?async=true 返回 202 并可在后台任务查询到完成结果', async () => {
        const req = new Request('http://localhost/api/import?async=true', {
            method: 'POST',
            body: JSON.stringify(buildMinimalBackup(2)),
        });

        const res = await POST(req);
        expect(res.status).toBe(202);
        const json = await res.json();
        expect(json.accepted).toBe(true);
        expect(typeof json.taskId).toBe('string');

        await new Promise((r) => setTimeout(r, 30));
        const task = listBackgroundTasks('user-1').find((t) => t.id === json.taskId);
        expect(task?.status).toBe('succeeded');
        expect(mocks.importBackupDataInBatches).toHaveBeenCalledTimes(1);
    });

    it('事务失败回滚时触发异步清理本次新落盘的外部媒体对象', async () => {
        mocks.persistBackupMedia.mockResolvedValue(['media:v1:abc123.webp']);
        mocks.importBackupData.mockRejectedValue(new Error('DB_TX_ABORTED'));

        const req = new Request('http://localhost/api/import', {
            method: 'POST',
            body: JSON.stringify(buildMinimalBackup(1)),
        });

        const res = await POST(req);
        expect(res.status).toBe(500);
        await new Promise((r) => setTimeout(r, 20));
        expect(mocks.cleanupOrphanMediaRefs).toHaveBeenCalledWith(['media:v1:abc123.webp']);
    });
});
