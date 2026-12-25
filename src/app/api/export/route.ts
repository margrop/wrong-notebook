import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createGzip } from "node:zlib";
import { Readable, pipeline } from "node:stream";
import { internalError, forbidden } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { getAppTimeZone } from "@/lib/config";
import { formatDateTime } from "@/lib/date-time";
import { normalizeFigureAlign, normalizeFigureScale } from "@/lib/figure-scale";
import { normalizeCustomAnswerSpacePx } from "@/lib/exam/exam-answer-space";
import { normalizeExamScore } from "@/lib/exam/exam-score";
import { createHash } from "node:crypto";
import { resolveImageToDataUrl } from "@/lib/media/persist";
import { getMediaStorage } from "@/lib/media/storage";
import {
    formatMediaRef,
    isDataUrl,
    isMediaRef,
    MIME_TO_EXT,
    normalizeAllowedMimeType,
    parseDataUrl,
} from "@/lib/media/refs";
import { buildBackupZipArchive } from "@/lib/backup/zip-archive";
import { exportSpeeches } from "@/lib/tts/speech-cache";
import type { AnimationNarrationSource } from "@/lib/tts/speech-cache";
import { sortTagsByParent } from "@/lib/tags/tag-hierarchy";
import { collectExtensions } from "@/lib/backup-extensions";
import { BACKUP_VERSION } from "@/lib/backup/format";
import type { BackupFile } from "@/lib/backup/format";
import { rowsBucket } from "@/lib/telemetry/schema";
import { recordEvent } from "@/lib/telemetry/server";

const logger = createLogger('api:export');

/** 逐批读取的条数：错题带原图、练习带生成题，千级数据时不一次性载入内存 */
const EXPORT_ERROR_ITEM_BATCH_SIZE = 200;
const EXPORT_REVIEW_SCHEDULE_BATCH_SIZE = 500;
const EXPORT_PRACTICE_RECORD_BATCH_SIZE = 200;
const EXPORT_PRACTICE_QUESTION_BATCH_SIZE = 200;
/** 试卷带整页作答照片与切图，单条体积大，批次更小 */
const EXPORT_EXAM_PAPER_BATCH_SIZE = 20;
const EXPORT_QUESTION_BANK_BATCH_SIZE = 10;

/** 按 id 游标分批读取，顺序稳定且不依赖 OFFSET */
async function* paginate<T extends { id: string }>(
    load: (cursor: string | undefined) => Promise<T[]>,
    size: number,
): AsyncGenerator<T[]> {
    let cursor: string | undefined;
    for (;;) {
        const batch = await load(cursor);
        if (batch.length > 0) yield batch;
        if (batch.length < size) return;
        cursor = batch[batch.length - 1].id;
    }
}

interface BackupStreamSource {
    exportAll: boolean;
    userId: string;
    includeMedia: boolean;
    mediaFiles?: Map<string, Uint8Array>;
    user: BackupFile['user'];
    subjects: unknown[];
    notebookShares: unknown[];
    systemTags: unknown[];
    customTags: unknown[];
    paperGroups: unknown[];
    customQuestionTypes: unknown[];
    extensions: unknown;
}

async function resolveExportImage(
    value: string | null | undefined,
    includeMedia: boolean,
    mediaFiles?: Map<string, Uint8Array>,
): Promise<string | null> {
    if (!value) return null;
    if (!includeMedia) return null;
    if (mediaFiles) {
        if (isMediaRef(value)) {
            if (!mediaFiles.has(value)) {
                const stored = await getMediaStorage().get(value);
                if (stored) {
                    mediaFiles.set(value, new Uint8Array(stored.buffer));
                }
            }
            return value;
        }
        if (isDataUrl(value)) {
            const parsed = parseDataUrl(value);
            const normalizedMime = parsed ? normalizeAllowedMimeType(parsed.mimeType) : null;
            if (parsed && normalizedMime) {
                const buf = Buffer.from(parsed.base64, "base64");
                const hash = createHash("sha256").update(buf).digest("hex");
                const ref = formatMediaRef(hash, MIME_TO_EXT[normalizedMime]);
                if (!mediaFiles.has(ref)) {
                    mediaFiles.set(ref, new Uint8Array(buf));
                }
                return ref;
            }
        }
        return value;
    }
    return resolveImageToDataUrl(value);
}

/**
 * 流式写出备份 JSON：每批序列化后立即交给压缩流，避免整份数据在内存中多次膨胀；
 * 大字段表（错题、练习、试卷、题库）按 id 游标分批读取。
 */
async function* streamBackupData(source: BackupStreamSource): AsyncGenerator<string> {
    const { exportAll, userId, includeMedia, mediaFiles } = source;
    const userFilter = exportAll ? {} : { userId };
    // 个人备份包含自有错题本中的全部题目（成员录入的题 userId 不同，仍归属该错题本）；
    // 无错题本的历史题目才按创建者归属，被移除的共享成员不得带走所有者错题本中的题目
    const errorItemWhere: Prisma.ErrorItemWhereInput = exportAll
        ? {}
        : { OR: [{ userId, subjectId: null }, { subject: { userId } }] };
    const counts = {
        subjects: source.subjects.length,
        notebookShares: source.notebookShares.length,
        systemTags: source.systemTags.length,
        customTags: source.customTags.length,
        errorItems: 0,
        reviewSchedules: 0,
        practiceRecords: 0,
        practiceQuestions: 0,
        examPapers: 0,
        paperGroups: source.paperGroups.length,
        customQuestionTypes: source.customQuestionTypes.length,
        questionBanks: 0,
    };
    const animations: AnimationNarrationSource[] = [];

    yield `{"version":${JSON.stringify(BACKUP_VERSION)}`;
    yield `,"exportedAt":${JSON.stringify(new Date().toISOString())}`;
    yield `,"scope":${JSON.stringify(exportAll ? 'all' : 'user')}`;
    yield `,"user":${JSON.stringify(source.user)}`;

    yield `,"subjects":${JSON.stringify(source.subjects)}`;
    yield `,"notebookShares":${JSON.stringify(source.notebookShares)}`;
    yield `,"systemTags":${JSON.stringify(source.systemTags)}`;
    yield `,"customTags":${JSON.stringify(source.customTags)}`;

    yield `,"errorItems":[`;
    let first = true;
    for await (const batch of paginate((cursor) => prisma.errorItem.findMany({
        where: errorItemWhere,
        include: { tags: true },
        orderBy: { id: 'asc' },
        take: EXPORT_ERROR_ITEM_BATCH_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }), EXPORT_ERROR_ITEM_BATCH_SIZE)) {
        for (const item of batch) {
            if (item.svgAnimation) animations.push({ language: 'zh', svg: item.svgAnimation });
            if (item.svgAnimationEn) animations.push({ language: 'en', svg: item.svgAnimationEn });
            const [resolvedOriginal, resolvedFigure, resolvedFigureUpload] = await Promise.all([
                resolveExportImage(item.originalImageUrl, includeMedia, mediaFiles),
                resolveExportImage(item.figureImage, includeMedia, mediaFiles),
                resolveExportImage(item.figureUploadImage, includeMedia, mediaFiles),
            ]);
            const mapped = {
                ...item,
                originalImageUrl: resolvedOriginal ?? '',
                figureImage: resolvedFigure,
                figureUploadImage: resolvedFigureUpload,
                figureScale: normalizeFigureScale(item.figureScale),
                figureAlign: normalizeFigureAlign(item.figureAlign),
                answerSpacePx: normalizeCustomAnswerSpacePx(item.answerSpacePx),
            };
            yield `${first ? '' : ','}${JSON.stringify(mapped)}`;
            first = false;
        }
        counts.errorItems += batch.length;
    }
    yield `]`;

    yield `,"reviewSchedules":[`;
    first = true;
    for await (const batch of paginate((cursor) => prisma.reviewSchedule.findMany({
        where: { errorItem: errorItemWhere },
        orderBy: { id: 'asc' },
        take: EXPORT_REVIEW_SCHEDULE_BATCH_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }), EXPORT_REVIEW_SCHEDULE_BATCH_SIZE)) {
        for (const row of batch) {
            yield `${first ? '' : ','}${JSON.stringify(row)}`;
            first = false;
        }
        counts.reviewSchedules += batch.length;
    }
    yield `]`;

    yield `,"practiceRecords":[`;
    first = true;
    for await (const batch of paginate((cursor) => prisma.practiceRecord.findMany({
        where: userFilter,
        orderBy: { id: 'asc' },
        take: EXPORT_PRACTICE_RECORD_BATCH_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }), EXPORT_PRACTICE_RECORD_BATCH_SIZE)) {
        for (const row of batch) {
            const resolvedOriginal = await resolveExportImage(row.originalImageUrl, includeMedia, mediaFiles);
            yield `${first ? '' : ','}${JSON.stringify({ ...row, originalImageUrl: resolvedOriginal })}`;
            first = false;
        }
        counts.practiceRecords += batch.length;
    }
    yield `]`;

    yield `,"practiceQuestions":[`;
    first = true;
    for await (const batch of paginate((cursor) => prisma.practiceQuestion.findMany({
        where: userFilter,
        orderBy: { id: 'asc' },
        take: EXPORT_PRACTICE_QUESTION_BATCH_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }), EXPORT_PRACTICE_QUESTION_BATCH_SIZE)) {
        for (const row of batch) {
            yield `${first ? '' : ','}${JSON.stringify(row)}`;
            first = false;
        }
        counts.practiceQuestions += batch.length;
    }
    yield `]`;

    yield `,"examPapers":[`;
    first = true;
    for await (const batch of paginate((cursor) => prisma.examPaper.findMany({
        where: userFilter,
        include: {
            questions: { orderBy: { order: 'asc' } },
            answerSheets: {
                orderBy: { page: 'asc' },
                include: { crops: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
            },
        },
        orderBy: { id: 'asc' },
        take: EXPORT_EXAM_PAPER_BATCH_SIZE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    }), EXPORT_EXAM_PAPER_BATCH_SIZE)) {
        for (const paper of batch) {
            const mappedQuestions = await Promise.all(paper.questions.map(async (question) => ({
                ...question,
                figureImage: await resolveExportImage(question.figureImage, includeMedia, mediaFiles),
                figureUploadImage: await resolveExportImage(question.figureUploadImage, includeMedia, mediaFiles),
                figureScale: normalizeFigureScale(question.figureScale),
                figureAlign: normalizeFigureAlign(question.figureAlign),
                answerSpacePx: normalizeCustomAnswerSpacePx(question.answerSpacePx),
                score: normalizeExamScore(question.score ?? null),
            })));
            const mappedAnswerSheets = await Promise.all(paper.answerSheets.map(async ({ userId: _sheetUserId, paperId: _sheetPaperId, crops, ...sheet }) => ({
                ...sheet,
                image: (await resolveExportImage(sheet.image, includeMedia, mediaFiles)) ?? (includeMedia ? sheet.image : ''),
                crops: await Promise.all(crops.map(async ({ sheetId: _cropSheetId, ...crop }) => ({
                    ...crop,
                    image: (await resolveExportImage(crop.image, includeMedia, mediaFiles)) ?? (includeMedia ? crop.image : ''),
                }))),
            })));
            const mapped = {
                ...paper,
                questions: mappedQuestions,
                answerSheets: mappedAnswerSheets,
            };
            yield `${first ? '' : ','}${JSON.stringify(mapped)}`;
            first = false;
        }
        counts.examPapers += batch.length;
    }
    yield `]`;

    yield `,"paperGroups":${JSON.stringify(source.paperGroups)}`;
    yield `,"customQuestionTypes":${JSON.stringify(source.customQuestionTypes)}`;

    yield `,"questionBanks":[`;
    if (exportAll) {
        first = true;
        for await (const batch of paginate((cursor) => prisma.questionBank.findMany({
            include: { questions: { orderBy: { createdAt: 'asc' } } },
            orderBy: { id: 'asc' },
            take: EXPORT_QUESTION_BANK_BATCH_SIZE,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        }), EXPORT_QUESTION_BANK_BATCH_SIZE)) {
            for (const bank of batch) {
                yield `${first ? '' : ','}${JSON.stringify(bank)}`;
                first = false;
            }
            counts.questionBanks += batch.length;
        }
    }
    yield `]`;

    // 云端语音只与动画讲解文字关联，导入后无需重新合成
    const ttsSpeeches = await exportSpeeches(animations);
    yield `,"ttsSpeeches":${JSON.stringify(ttsSpeeches)}`;

    // 待校对任务与未完成批次不再进入备份（第 13 版）：它们带整页图片，只在原设备继续处理
    yield `,"importTasks":[]`;
    yield `,"importBatches":[]`;
    yield `,"extensions":${JSON.stringify(source.extensions)}`;
    yield `}`;

    logger.info({
        userId,
        scope: exportAll ? 'all' : 'user',
        subjectsCount: counts.subjects,
        notebookSharesCount: counts.notebookShares,
        systemTagsCount: counts.systemTags,
        customTagsCount: counts.customTags,
        errorItemsCount: counts.errorItems,
        reviewSchedulesCount: counts.reviewSchedules,
        practiceRecordsCount: counts.practiceRecords,
        practiceQuestionsCount: counts.practiceQuestions,
        examPapersCount: counts.examPapers,
        importTasksCount: 0,
        importBatchesCount: 0,
        ttsSpeechesCount: ttsSpeeches.length,
        questionBanksCount: counts.questionBanks,
        customQuestionTypesCount: counts.customQuestionTypes,
    }, 'Data export completed');
    void recordEvent("data_exported", { scope: exportAll ? "all" : "user", rows: rowsBucket(counts.errorItems) });
}

export const GET = withUser(async (req: Request, { user, session }: AuthenticatedContext) => {
    const { searchParams } = new URL(req.url);
    const exportAll = searchParams.get('all') === 'true';
    // 备份含题目原图与云端语音，网页导出默认请求 gzip 压缩，导入时自动解压
    const compress = searchParams.get('compress') === 'gzip';
    const format = searchParams.get('format') === 'zip' ? 'zip' : 'json';
    const includeMedia = searchParams.get('includeMedia') !== 'false';

    // 只有管理员可以导出全部数据
    if (exportAll && session.user.role !== 'admin') {
        return forbidden("Admin role required");
    }

    try {
        const userFilter = exportAll ? {} : { userId: user.id };

        const subjects = await prisma.subject.findMany({
            where: userFilter,
        });

        // 共享关系随所有者备份导出：记录成员邮箱与角色，导入时按邮箱重建（version 27）
        const notebookShares = await prisma.notebookShare.findMany({
            where: exportAll ? {} : { subject: { userId: user.id } },
            select: {
                id: true,
                subjectId: true,
                role: true,
                status: true,
                createdAt: true,
                updatedAt: true,
                member: { select: { email: true, name: true } },
                invitedBy: { select: { email: true } },
            },
        });

        // 系统标签按 tagSet 分组导出，避免不同体系的系统标签混淆
        const systemTags = await prisma.knowledgeTag.findMany({
            where: {
                isSystem: true,
            },
        });
        const customTags = await prisma.knowledgeTag.findMany({
            where: {
                ...userFilter,
                isSystem: false,
            },
        });

        const paperGroups = await prisma.paperGroup.findMany({
            where: userFilter,
        });

        // 自定义题型按用户隔离；备份后错题的 questionType key 才能在导入端还原名称
        const customQuestionTypes = await prisma.customQuestionType.findMany({
            where: userFilter,
        });

        // fork 项目注册的扩展数据（上游为空对象），导出文件版本 7 起携带
        const extensions = await collectExtensions({ userIds: exportAll ? null : [user.id] });

        const mediaFiles = format === 'zip' ? new Map<string, Uint8Array>() : undefined;
        const source: BackupStreamSource = {
            exportAll,
            userId: user.id,
            includeMedia,
            mediaFiles,
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
                educationStage: user.educationStage,
                enrollmentYear: user.enrollmentYear,
                gradeRecognitionMode: user.gradeRecognitionMode,
                fixedGradeSemester: user.fixedGradeSemester,
                role: user.role,
                confirmBeforeImport: user.confirmBeforeImport,
                questionDuplicateThreshold: user.questionDuplicateThreshold,
                masteryThreshold: user.masteryThreshold,
                enableGeogebra: user.enableGeogebra,
                enableSvgAnimation: user.enableSvgAnimation,
                themePreference: user.themePreference,
                mobileNavFourth: user.mobileNavFourth,
                adminOwnNotebookEnabled: user.role === 'admin' && user.id === session.user.id ? user.adminOwnNotebookEnabled : undefined,
            },
            subjects,
            notebookShares: notebookShares.map((share) => ({
                id: share.id,
                subjectId: share.subjectId,
                memberEmail: share.member.email,
                memberName: share.member.name,
                invitedByEmail: share.invitedBy.email,
                role: share.role,
                status: share.status,
                createdAt: share.createdAt,
                updatedAt: share.updatedAt,
            })),
            systemTags: sortTagsByParent(systemTags),
            customTags: sortTagsByParent(customTags),
            paperGroups,
            customQuestionTypes,
            extensions,
        };

        const dateStr = formatDateTime(new Date(), 'yyyy-MM-dd', getAppTimeZone());
        if (format === 'zip') {
            const jsonParts: Buffer[] = [];
            for await (const chunk of streamBackupData(source)) {
                jsonParts.push(Buffer.from(chunk, 'utf8'));
            }
            const zipBytes = buildBackupZipArchive(Buffer.concat(jsonParts), mediaFiles ?? new Map());
            const zipFilename = exportAll
                ? `wrong-notebook-export-all-${dateStr}.zip`
                : `wrong-notebook-export-${dateStr}.zip`;
            return new NextResponse(Buffer.from(zipBytes), {
                headers: {
                    'Content-Type': 'application/zip',
                    'Content-Disposition': `attachment; filename="${zipFilename}"`,
                },
            });
        }

        const filename = exportAll
            ? `wrong-notebook-export-all-${dateStr}.json`
            : `wrong-notebook-export-${dateStr}.json`;

        // 响应体按字节读取，先把 JSON 片段编码为 Buffer，再交给压缩流
        const bytes = (async function* () {
            for await (const chunk of streamBackupData(source)) yield Buffer.from(chunk, 'utf8');
        })();
        const chunks = Readable.from(bytes);
        // 异步流式压缩，不阻塞事件循环；不输出缩进，减少序列化开销
        // Node 的 toWeb 与 DOM ReadableStream 运行时同构，仅类型声明来源不同
        // pipeline 把读取失败转给压缩流并销毁两端，响应流随之报错；裸 pipe 不转发 'error'，
        // 源流出错会变成未捕获异常，压缩流也永远不会结束
        const gzip = compress ? createGzip() : null;
        if (gzip) pipeline(chunks, gzip, () => { /* 错误已通过销毁压缩流传给响应流 */ });
        const body = Readable.toWeb(gzip ?? chunks) as unknown as ReadableStream;

        return new NextResponse(body, {
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Disposition': `attachment; filename="${filename}"`,
            },
        });
    } catch (error) {
        logger.error({ error, userId: user.id }, 'Export failed');
        return internalError("Failed to export data", { error, scope: "api:export" });
    }
});
