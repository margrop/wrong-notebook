import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { gzipSync } from "node:zlib";
import { internalError, forbidden } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { getAppTimeZone } from "@/lib/config";
import { formatDateTime } from "@/lib/date-time";
import { normalizeFigureAlign, normalizeFigureScale } from "@/lib/figure-scale";
import { normalizeCustomAnswerSpacePx } from "@/lib/exam/exam-answer-space";
import { normalizeExamScore } from "@/lib/exam/exam-score";
import { exportSpeeches } from "@/lib/tts/speech-cache";
import { sortTagsByParent } from "@/lib/tags/tag-hierarchy";
import { collectExtensions } from "@/lib/backup-extensions";
import { BACKUP_VERSION } from "@/lib/backup/format";
import type { BackupFile } from "@/lib/backup/format";
import { rowsBucket } from "@/lib/telemetry/schema";
import { recordEvent } from "@/lib/telemetry/server";

const logger = createLogger('api:export');

/** 备份逐批读取错题，千级数据时不一次性把全部原图、动画等大字段载入内存 */
const EXPORT_ERROR_ITEM_BATCH_SIZE = 200;

type ExportErrorItemRow = Prisma.ErrorItemGetPayload<{ include: { tags: true } }>;

/** 按 id 游标分批读取错题及标签，顺序稳定且不依赖 OFFSET */
async function fetchExportErrorItems(where: Prisma.ErrorItemWhereInput): Promise<ExportErrorItemRow[]> {
    const rows: ExportErrorItemRow[] = [];
    let cursor: string | undefined;
    for (;;) {
        const batch = await prisma.errorItem.findMany({
            where,
            include: { tags: true },
            orderBy: { id: 'asc' },
            take: EXPORT_ERROR_ITEM_BATCH_SIZE,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        rows.push(...batch);
        if (batch.length < EXPORT_ERROR_ITEM_BATCH_SIZE) break;
        cursor = batch[batch.length - 1].id;
    }
    return rows;
}

export const GET = withUser(async (req: Request, { user, session }: AuthenticatedContext) => {
    const { searchParams } = new URL(req.url);
    const exportAll = searchParams.get('all') === 'true';
    // 备份含题目原图与云端语音，网页导出默认请求 gzip 压缩，导入时自动解压
    const compress = searchParams.get('compress') === 'gzip';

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

        // 个人备份包含自有错题本中的全部题目（成员录入的题 userId 不同，仍归属该错题本）；
        // 无错题本的历史题目才按创建者归属，被移除的共享成员不得带走所有者错题本中的题目
        const errorItemWhere: Prisma.ErrorItemWhereInput = exportAll
            ? {}
            : { OR: [{ userId: user.id, subjectId: null }, { subject: { userId: user.id } }] };
        const errorItems = await fetchExportErrorItems(errorItemWhere);

        // 复习计划随题导出：成员录入到所有者错题本的题目也要包含其复习计划
        const reviewSchedules = await prisma.reviewSchedule.findMany({
            where: { errorItem: errorItemWhere },
        });

        const practiceRecords = await prisma.practiceRecord.findMany({
            where: userFilter,
        });

        const practiceQuestions = await prisma.practiceQuestion.findMany({
            where: userFilter,
        });

        const examPapers = await prisma.examPaper.findMany({
            where: userFilter,
            include: {
                questions: { orderBy: { order: 'asc' } },
                answerSheets: {
                    orderBy: { page: 'asc' },
                    include: { crops: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } },
                },
            },
        });

        const paperGroups = await prisma.paperGroup.findMany({
            where: userFilter,
        });

        // 自定义题型按用户隔离；备份后错题的 questionType key 才能在导入端还原名称
        const customQuestionTypes = await prisma.customQuestionType.findMany({
            where: userFilter,
        });

        // 真题库为全站共享：整站备份（all=true）包含全部题库，个人备份不包含
        const questionBanks = exportAll
            ? await prisma.questionBank.findMany({
                include: {
                    questions: { orderBy: { createdAt: 'asc' } },
                },
            })
            : [];

        // 待校对任务与未完成批次不再进入备份（第 13 版）：它们带整页图片，只在原设备继续处理
        const importBatches: unknown[] = [];
        const importTasks: unknown[] = [];

        // 与动画讲解文字一致的云端语音（MP3），导入后无需重新合成
        const ttsSpeeches = await exportSpeeches(errorItems.flatMap((item) => [
            ...(item.svgAnimation ? [{ language: 'zh' as const, svg: item.svgAnimation }] : []),
            ...(item.svgAnimationEn ? [{ language: 'en' as const, svg: item.svgAnimationEn }] : []),
        ]));

        // fork 项目注册的扩展数据（上游为空对象），导出文件版本 7 起携带
        const extensions = await collectExtensions({ userIds: exportAll ? null : [user.id] });

        const exportData = {
            version: BACKUP_VERSION,
            exportedAt: new Date().toISOString(),
            scope: exportAll ? 'all' : 'user',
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
            errorItems: errorItems.map((item) => ({
                ...item,
                figureScale: normalizeFigureScale(item.figureScale),
                figureAlign: normalizeFigureAlign(item.figureAlign),
                answerSpacePx: normalizeCustomAnswerSpacePx(item.answerSpacePx),
            })),
            reviewSchedules,
            practiceRecords,
            practiceQuestions,
            examPapers: examPapers.map((paper) => ({
                ...paper,
                questions: paper.questions.map((question) => ({
                    ...question,
                    figureScale: normalizeFigureScale(question.figureScale),
                    figureAlign: normalizeFigureAlign(question.figureAlign),
                    answerSpacePx: normalizeCustomAnswerSpacePx(question.answerSpacePx),
                    score: normalizeExamScore(question.score ?? null),
                })),
                answerSheets: paper.answerSheets.map(({ userId: _sheetUserId, paperId: _sheetPaperId, crops, ...sheet }) => ({
                    ...sheet,
                    crops: crops.map(({ sheetId: _cropSheetId, ...crop }) => crop),
                })),
            })),
            paperGroups,
            customQuestionTypes,
            questionBanks,
            ttsSpeeches,
            importTasks,
            importBatches,
            extensions,
        } satisfies BackupFile;

        logger.info({
            userId: user.id,
            scope: exportAll ? 'all' : 'user',
            subjectsCount: subjects.length,
            notebookSharesCount: notebookShares.length,
            systemTagsCount: systemTags.length,
            customTagsCount: customTags.length,
            errorItemsCount: errorItems.length,
            reviewSchedulesCount: reviewSchedules.length,
            practiceRecordsCount: practiceRecords.length,
            practiceQuestionsCount: practiceQuestions.length,
            examPapersCount: examPapers.length,
            importTasksCount: importTasks.length,
            importBatchesCount: importBatches.length,
            ttsSpeechesCount: ttsSpeeches.length,
            questionBanksCount: questionBanks.length,
            customQuestionTypesCount: customQuestionTypes.length,
        }, 'Data export completed');

        void recordEvent("data_exported", { scope: exportAll ? "all" : "user", rows: rowsBucket(errorItems.length) });
        const jsonString = JSON.stringify(exportData, null, 2);
        const body = compress ? gzipSync(Buffer.from(jsonString, 'utf8')) : jsonString;
        const filename = exportAll
            ? `wrong-notebook-export-all-${formatDateTime(new Date(), 'yyyy-MM-dd', getAppTimeZone())}.json`
            : `wrong-notebook-export-${formatDateTime(new Date(), 'yyyy-MM-dd', getAppTimeZone())}.json`;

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
