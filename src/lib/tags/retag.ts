import "server-only";

import { prisma } from "@/lib/prisma";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { getAIService } from "@/lib/ai";
import type { AiCallScope } from "@/lib/ai";
import { getMathTagsFromDB, getScopeTagsFromDB, getUserScopeTagsFromDB } from "@/lib/ai/tag-service";
import { getActiveCustomQuestionTypes } from "@/lib/question/custom-question-type-store";
import { calculateGradeNumber } from "@/lib/tags/knowledge-tags";
import { calculateGrade } from "@/lib/grade-calculator";
import { resolveNotebookScope, SUBJECT_DISPLAY_NAMES } from "@/lib/notebook-scope";
import { createLogger } from "@/lib/logger";
import { getDefaultPaperLevelGroupId } from "@/lib/paper-level";
import { getAppTimeZone } from "@/lib/config";
import { resolveOrCreateTags } from "@/lib/tags/tag-resolver";
import { findParentTagIdForGrade } from "@/lib/tags/tag-recognition";
import { startBackgroundTask } from "@/lib/background-tasks";
import type { BackgroundTaskHandle } from "@/lib/background-tasks";
import { parseSubQuestions, serializeSubQuestions } from "@/lib/question/sub-questions";
import type { SubQuestion } from "@/lib/question/sub-questions";

const logger = createLogger('retag');

// 批量重新标注时同时处理的题目数
const CONCURRENCY = 2;

export interface RetagResult {
    errorItemId: string;
    tags: string[];
    difficultyStars: number | null; // AI 评定的难度星级，未给出时为空
    /** AI 判断的题型（内置或 custom_N）；只在题目当前题型为空时返回，已有题型不覆盖 */
    questionType: string | null;
}

interface TagSuggestion {
    tagNames: string[];                  // 新系统标签 + 新建的用户标签 + 保留的自定义标签
    difficultyStars: number | null;
    questionType: string | null;
    paperLevel: string | null;
    newTagIds: string[];
    oldSystemTags: { id: string; name: string }[];
    /** 该学段没有课程库时 AI 自行命名的标签，保存时按当前用户新建 */
    createdTagNames: string[];
    /** 只写在旧 knowledgePoints 字段、尚未落到标签关系上的自定义标签，保存时保留 */
    legacyCustomTagNames: string[];
    tagScope: { subjectKey: string; tagSet: string; gradeSemester: string | null };
    /** 多小问题目：AI 逐问选出的知识点，保存时写入小问 JSON */
    subQuestionTags: { index: number; tags: string[]; auxTags: string[] }[];
    /** 题目已有小问（含人工修正边界），保存时按新标签合并 */
    subQuestions: SubQuestion[];
}

/**
 * 解析旧 knowledgePoints 字段（JSON 数组，兼容逗号分隔），返回去重后的标签名
 */
function parseLegacyKnowledgePoints(raw: string | null): string[] {
    if (!raw) return [];
    let parsed: string[] = [];
    try {
        const value: unknown = JSON.parse(raw);
        if (Array.isArray(value)) {
            parsed = value.filter((tag): tag is string => typeof tag === 'string');
        }
    } catch {
        parsed = raw.split(',').map((tag) => tag.trim()).filter(Boolean);
    }
    return [...new Set(parsed.map((name) => name.trim()).filter(Boolean))];
}

/**
 * 可复用的标签建议入参：题目文本、答案解析与可选知识点范围
 */
export interface SuggestTagsForTextInput {
    questionText: string;
    answerText?: string | null;
    analysis?: string | null;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    /** 目标错题本的学段/学科/标签体系/名称；为空时按数学处理 */
    notebook?: { stage: string | null; subjectKey: string | null; tagSet: string | null; name: string } | null;
    /** 用户年级信息（未提供错题本学科时按数学标签需要） */
    user?: { educationStage: string | null; enrollmentYear: number | null } | null;
    gradeSemester?: string | null;
    /** 多小问题目：逐问选择知识点 */
    subQuestions?: SubQuestion[];
    /** AI 用量记入的用户和操作 */
    aiScope: AiCallScope;
}

/**
 * 可复用的标签建议出参
 */
export interface SuggestTagsForTextResult {
    tags: string[];
    difficultyStars: number | null;
    questionType: string | null;
    /** 该学段没有内置课程知识点：tags 中不在系统库里的名称需要落库为当前用户的标签 */
    allowCustom?: boolean;
    /** 多小问题目逐问建议；没有小问或旧模型未输出时为空 */
    subTags?: { index: number; tags: string[]; auxTags: string[] }[];
}

/**
 * 基于题目文本、答案解析与可选知识点范围，调用 AI 选出知识点、评定难度与题型（可复用）
 */
export async function suggestTagsForText(input: SuggestTagsForTextInput): Promise<SuggestTagsForTextResult> {
    // 候选知识点 = 错题本学段 + 学科 + 标签体系下的全部标签；
    // 不在错题本中或错题本学科未知时按数学处理，并按学生年级取标签（与识别时的默认行为一致）
    const scope = input.notebook ? resolveNotebookScope({ stage: input.notebook.stage, subjectKey: input.notebook.subjectKey, name: input.notebook.name ?? '' }) : null;
    const subjectKey = scope?.subject || 'math';
    const itemTagSet = input.notebook?.tagSet || 'default';
    const userId = input.aiScope.userId;
    let allowedTags: string[];
    let allowCustom = false;
    if (scope?.subject) {
        const systemTags = await getScopeTagsFromDB(scope.subject, scope.stage, itemTagSet);
        // 该学段没有内置课程知识点（如大学）：把本错题本已有的用户标签作为优先复用清单，允许 AI 自行命名
        allowCustom = systemTags.length === 0;
        allowedTags = allowCustom
            ? await getUserScopeTagsFromDB(scope.subject, scope.stage, itemTagSet, userId)
            : systemTags;
    } else {
        allowedTags = await getMathTagsFromDB(calculateGradeNumber(input.user?.educationStage ?? null, input.user?.enrollmentYear ?? null, getAppTimeZone()));
    }
    if (allowedTags.length === 0 && !allowCustom) {
        throw new Error('NO_AVAILABLE_TAGS');
    }

    const gradeSemester = input.gradeSemester
        || (input.user?.educationStage && input.user?.enrollmentYear
            ? calculateGrade(input.user.educationStage, input.user.enrollmentYear, new Date(), 'zh', getAppTimeZone())
            : null);

    const ai = await getAIService(input.aiScope);
    const customQuestionTypes = await getActiveCustomQuestionTypes(userId);
    const { tags: chosen, difficultyStars, questionType, subTags } = await ai.suggestKnowledgeTags({
        questionText: input.questionText,
        answerText: input.answerText,
        analysis: input.analysis,
        wrongAnswerText: input.wrongAnswerText,
        mistakeAnalysis: input.mistakeAnalysis,
        subject: SUBJECT_DISPLAY_NAMES[subjectKey],
        allowedTags,
        gradeSemester,
        customQuestionTypes,
        ...(allowCustom ? { allowCustom: true } : {}),
        ...(input.subQuestions?.length ? {
            subQuestions: input.subQuestions.map(({ index, stem, answer }) => ({ index, stem, answer })),
        } : {}),
    });
    if (chosen.length === 0) {
        throw new Error('NO_TAGS_SELECTED');
    }
    return {
        tags: chosen,
        difficultyStars,
        questionType,
        ...(allowCustom ? { allowCustom: true } : {}),
        ...(subTags?.length ? { subTags } : {}),
    };
}

/**
 * 用 AI 从当前知识点库中为一道错题选取知识点并评定难度星级（不保存）：题目与解答过程一并交给 AI；系统标签换成 AI 选出的，保留自定义标签
 */
async function suggestTagsForItem(errorItemId: string, userId: string): Promise<TagSuggestion> {
    const item = await prisma.errorItem.findUnique({
        where: { id: errorItemId },
        select: {
            userId: true,
            questionText: true,
            answerText: true,
            analysis: true,
            wrongAnswerText: true,
            mistakeAnalysis: true,
            gradeSemester: true,
            paperLevel: true,
            questionType: true,
            knowledgePoints: true,
            subQuestions: true,
            subject: { select: { name: true, stage: true, subjectKey: true, tagSet: true } },
            tags: { select: { id: true, name: true, isSystem: true } },
            user: { select: { educationStage: true, enrollmentYear: true } },
        },
    });
    if (!item || item.userId !== userId) {
        throw new Error('ITEM_NOT_FOUND');
    }
    if (!item.questionText?.trim()) {
        throw new Error('NO_QUESTION_TEXT');
    }

    const itemSubQuestions = parseSubQuestions(item.subQuestions);
    const { tags: chosen, difficultyStars, questionType, allowCustom: allowCustomForItem, subTags: chosenSubTags } = await suggestTagsForText({
        questionText: item.questionText,
        answerText: item.answerText,
        analysis: item.analysis,
        wrongAnswerText: item.wrongAnswerText,
        mistakeAnalysis: item.mistakeAnalysis,
        notebook: item.subject,
        user: item.user,
        gradeSemester: item.gradeSemester,
        ...(itemSubQuestions.length > 0 ? { subQuestions: itemSubQuestions } : {}),
        aiScope: { userId, kind: 'retag' },
    });
    // 小问标签并入整题标签汇总：保存时一并落到标签关系，统计按小问证据使用时也能按名称找到体系
    const subQuestionTags = itemSubQuestions.length > 0 ? (chosenSubTags ?? []) : [];
    const subTagNames = [...new Set(subQuestionTags.flatMap((entry) => [...entry.tags, ...entry.auxTags]))];
    const allChosen = [...new Set([...chosen, ...subTagNames])];

    // 候选知识点 = 错题本学段 + 学科 + 标签体系下的全部标签；
    // 不在错题本中或错题本学科未知时按数学处理，并按学生年级取标签（与识别时的默认行为一致）
    const scope = item.subject ? resolveNotebookScope(item.subject) : null;
    const subjectKey = scope?.subject || 'math';
    const itemTagSet = item.subject?.tagSet || 'default';

    // 同名系统标签可能出现在多个年级或多个体系下，限定当前错题本的 tagSet，取第一个即可
    const systemTags = await prisma.knowledgeTag.findMany({
        where: { isSystem: true, subject: subjectKey, tagSet: itemTagSet, name: { in: allChosen } },
        select: { id: true, name: true },
    });
    const tagIdByName = new Map<string, string>();
    for (const tag of systemTags) {
        if (!tagIdByName.has(tag.name)) tagIdByName.set(tag.name, tag.id);
    }
    const newTags = allChosen.filter((name) => tagIdByName.has(name));
    // 该学段没有课程库时（如大学），AI 自行命名的标签需要落库为当前用户的标签
    const createdTagNames = allowCustomForItem ? allChosen.filter((name) => !tagIdByName.has(name)) : [];
    const customTags = item.tags.filter((tag) => !tag.isSystem);

    // 旧 knowledgePoints 字段里的自定义标签（尚未建立标签关系）也要保留，避免重新识别后从页面消失。
    // 同名系统标签仍按「替换原有系统标签」的语义交给 AI 重选；只有自定义标签或库里不存在的名称才保留。
    const legacyTagNames = parseLegacyKnowledgePoints(item.knowledgePoints);
    const legacyRecords = legacyTagNames.length > 0
        ? await prisma.knowledgeTag.findMany({
            where: { name: { in: legacyTagNames }, subject: subjectKey, tagSet: itemTagSet },
            select: { name: true, isSystem: true },
        })
        : [];
    const customLegacyNames = new Set(legacyRecords.filter((tag) => !tag.isSystem).map((tag) => tag.name));
    const knownLegacyNames = new Set(legacyRecords.map((tag) => tag.name));
    const legacyCustomTagNames = legacyTagNames.filter(
        (name) => customLegacyNames.has(name) || !knownLegacyNames.has(name),
    );

    const preservedCustomNames = [...customTags.map((tag) => tag.name), ...legacyCustomTagNames]
        .filter((name) => !newTags.includes(name) && !createdTagNames.includes(name));
    const uniquePreservedCustomNames = [...new Set(preservedCustomNames)];

    return {
        tagNames: [...newTags, ...createdTagNames, ...uniquePreservedCustomNames],
        difficultyStars,
        // 只在题目当前题型为空时写入 AI 判断的题型，已有题型不覆盖
        questionType: !item.questionType ? questionType : null,
        paperLevel: item.paperLevel,
        newTagIds: newTags.map((name) => tagIdByName.get(name)!),
        oldSystemTags: item.tags.filter((tag) => tag.isSystem).map(({ id, name }) => ({ id, name })),
        createdTagNames,
        legacyCustomTagNames,
        tagScope: { subjectKey, tagSet: itemTagSet, gradeSemester: item.gradeSemester },
        subQuestionTags,
        subQuestions: itemSubQuestions,
    };
}

/**
 * 只返回 AI 建议的知识点、不保存，供编辑标签时预填
 */
export async function previewRetagErrorItem(errorItemId: string, userId: string): Promise<RetagResult> {
    const { tagNames, difficultyStars, questionType } = await suggestTagsForItem(errorItemId, userId);
    return { errorItemId, tags: tagNames, difficultyStars, questionType };
}

/**
 * 用 AI 从当前知识点库中为一道题重新选取知识点并评定难度星级后保存：替换原有系统标签，保留自定义标签；
 * AI 未给出星级时保留原星级；只在题目当前题型为空时写入 AI 判断的题型
 */
export async function retagErrorItem(errorItemId: string, userId: string): Promise<RetagResult> {
    const { tagNames, newTagIds, oldSystemTags, difficultyStars, questionType, paperLevel, createdTagNames, legacyCustomTagNames, tagScope, subQuestionTags, subQuestions } = await suggestTagsForItem(errorItemId, userId);
    const defaultPaperLevel = !paperLevel ? await getDefaultPaperLevelGroupId(userId, difficultyStars) : null;
    // 已有小问且 AI 给出逐问标签时，按序号替换该小问的核心/辅助知识点；未给出的小问保留原标签
    const subTagByIndex = new Map(subQuestionTags.map((entry) => [entry.index, entry]));
    const nextSubQuestions = subQuestions.length > 0 && subTagByIndex.size > 0
        ? serializeSubQuestions(subQuestions.map((question) => {
            const suggestion = subTagByIndex.get(question.index);
            if (!suggestion) return question;
            return {
                ...question,
                tags: suggestion.tags,
                auxTags: suggestion.auxTags,
            };
        }))
        : null;

    await runSerializedTransaction(async (tx) => {
        // 该学段没有课程库时，AI 自行命名的知识点落库为当前用户的标签（挂在对应年级节点下）
        const created = createdTagNames.length > 0
            ? await resolveOrCreateTags(tx, { userId, tagNames: createdTagNames, ...tagScope })
            : [];
        // 旧字段里的自定义标签按名称优先复用非系统标签（含早期迁移脚本建的 userId=null 记录），没有则挂年级节点新建
        const legacyTagIds: string[] = [];
        for (const tagName of legacyCustomTagNames) {
            const existing = await tx.knowledgeTag.findFirst({
                where: {
                    name: tagName,
                    subject: tagScope.subjectKey,
                    tagSet: tagScope.tagSet,
                    isSystem: false,
                    OR: [{ userId }, { userId: null }],
                },
                select: { id: true },
            });
            if (existing) {
                legacyTagIds.push(existing.id);
                continue;
            }
            const parentId = await findParentTagIdForGrade(tagScope.gradeSemester, tagScope.subjectKey, tx, tagScope.tagSet);
            const legacyTag = await tx.knowledgeTag.create({
                data: { name: tagName, subject: tagScope.subjectKey, isSystem: false, userId, parentId, tagSet: tagScope.tagSet },
            });
            legacyTagIds.push(legacyTag.id);
        }
        const connectIds = [...new Set([...newTagIds, ...created.map((tag) => tag.id), ...legacyTagIds])];
        await tx.errorItem.update({
            where: { id: errorItemId },
            data: {
                ...(difficultyStars !== null ? { difficultyStars } : {}),
                ...(questionType ? { questionType } : {}),
                ...(defaultPaperLevel ? { paperLevel: defaultPaperLevel } : {}),
                ...(nextSubQuestions !== null ? { subQuestions: nextSubQuestions } : {}),
                tags: {
                    disconnect: oldSystemTags.map((tag) => ({ id: tag.id })),
                    connect: connectIds.map((id) => ({ id })),
                },
            },
        });
    });

    logger.info({ errorItemId, before: oldSystemTags.map((tag) => tag.name), after: tagNames, createdTagNames, legacyCustomTagNames, difficultyStars, questionType }, 'Error item retagged');
    return { errorItemId, tags: tagNames, difficultyStars, questionType };
}

export interface RetagJobStatus {
    subjectId: string;
    total: number;
    done: number;
    failed: number;
    running: boolean;
    startedAt: string;
    finishedAt: string | null;
}

// 后台批量任务：按错题本记录，共享成员共用同一任务；进程重启后丢失（可重新发起）
const jobs = new Map<string, RetagJobStatus>();
/** 已结束任务保留时长；期间再次发起可复用最近结果 */
const RETAG_JOB_TTL_MS = 30 * 60 * 1000;
/** 登记表上限，超出时优先清理最早结束的任务 */
const MAX_RETAG_JOBS = 100;

/** 清理过期与超量的已结束任务；进行中的始终保留 */
function pruneRetagJobs(now = Date.now()) {
    for (const [key, job] of jobs) {
        if (!job.running && job.finishedAt && now - Date.parse(job.finishedAt) > RETAG_JOB_TTL_MS) {
            jobs.delete(key);
        }
    }
    if (jobs.size <= MAX_RETAG_JOBS) return;
    const finished = [...jobs.entries()]
        .filter(([, job]) => !job.running)
        .sort((a, b) => (a[1].finishedAt ?? '').localeCompare(b[1].finishedAt ?? ''));
    for (const [key] of finished.slice(0, jobs.size - MAX_RETAG_JOBS)) jobs.delete(key);
}

export function getRetagJob(subjectId: string): RetagJobStatus | null {
    pruneRetagJobs();
    return jobs.get(subjectId) ?? null;
}

/**
 * 在后台为错题本中的全部题目重新生成知识点；同一错题本已在运行时直接返回当前状态。
 *
 * taskHandle 为路由层用 reserveBackgroundTask 预占的句柄（按 target 防重复），
 * 传入时用它替代内部自建的后台任务登记，便于路由层在额度不足等场景统一 cancel。
 */
export async function startRetagJob(userId: string, subjectId: string, taskHandle?: BackgroundTaskHandle): Promise<RetagJobStatus> {
    pruneRetagJobs();
    const existing = jobs.get(subjectId);
    if (existing?.running) {
        taskHandle?.cancel();
        return existing;
    }

    // 先同步占位再查库：共享错题本的不同成员并发发起时只有一个能进入，避免同时改写标签
    const status: RetagJobStatus = {
        subjectId,
        total: 0,
        done: 0,
        failed: 0,
        running: true,
        startedAt: new Date().toISOString(),
        finishedAt: null,
    };
    jobs.set(subjectId, status);

    let items: { id: string }[];
    let notebook: { name: string } | null;
    try {
        // 共享错题本的题可能由成员创建（userId 不同），批量标注按错题本取全部题目
        items = await prisma.errorItem.findMany({
            where: { subjectId },
            select: { id: true },
            orderBy: { createdAt: 'asc' },
        });
        notebook = await prisma.subject.findUnique({ where: { id: subjectId }, select: { name: true } });
    } catch (error) {
        // 查库失败时撤下占位，下次请求可正常重试（路由层同时 cancel 后台任务句柄）
        if (jobs.get(subjectId) === status) jobs.delete(subjectId);
        throw error;
    }
    status.total = items.length;
    status.running = items.length > 0;
    status.finishedAt = items.length > 0 ? null : new Date().toISOString();
    const task = taskHandle ?? startBackgroundTask({ userId, kind: 'retag_notebook', subject: notebook?.name ?? null, link: `/notebooks/${subjectId}`, total: items.length });
    if (items.length === 0) {
        // 空错题本：没有需要执行的工作，立即成功结束
        task.succeed();
    }

    const queue = items.map((item) => item.id);
    const worker = async () => {
        while (queue.length > 0) {
            const id = queue.shift()!;
            try {
                await retagErrorItem(id, userId);
            } catch (error) {
                status.failed++;
                logger.warn({ errorItemId: id, error: error instanceof Error ? error.message : String(error) }, 'Retag failed');
            } finally {
                status.done++;
                task.setProgress(status.done, status.total, status.failed);
            }
        }
    };
    void Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker)).finally(() => {
        status.running = false;
        status.finishedAt = new Date().toISOString();
        if (status.total > 0 && status.failed === status.total) task.fail('ALL_FAILED');
        else task.succeed();
        logger.info({ subjectId, total: status.total, failed: status.failed }, 'Retag job finished');
    });

    return status;
}
