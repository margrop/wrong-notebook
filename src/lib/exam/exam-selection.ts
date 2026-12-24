import "server-only";

import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { getMasteryThreshold } from "@/lib/mastery";
import { DEFAULT_MASTERY_THRESHOLD, MASTERY_STATUSES, masteryStatusWhere } from "@/lib/mastery-status";
import { QUESTION_TYPES } from "@/lib/question/question-type";
import { orderByQuestionIds, parseQuestionIdEntries, questionIdQueryParts } from "@/lib/exam/exam-question-ids";
import { DEFAULT_EXAM_PICK_RULE, NO_ITEM_SOURCE, resolveMasteryStatuses } from "@/lib/exam/exam-types";
import type { ExamPickRule, ExamSelection } from "@/lib/exam/exam-types";

/** 组卷抽题条件构造与原题选择。 */

// SQLite 单条查询的参数上限通常为 999；关联查询按 500 个错题分批，避免
// Prisma 为 1000+ 道错题展开 relation 查询时触发参数溢出或查询引擎崩溃。
const EXAM_SELECTION_RELATION_BATCH_SIZE = 500;


/** 将额外的 AND 条件安全追加到 Prisma where.AND 数组 */
function appendAndCondition<T extends { AND?: T | T[] }>(where: T, condition: T): void {
    const existing = where.AND;
    const andArray: T[] = Array.isArray(existing) ? [...existing] : existing ? [existing] : [];
    andArray.push(condition);
    where.AND = andArray;
}

/** 拆解多选来源条件：去重具体来源文本，并识别是否包含「未设置」 */
export function parseItemSourceFilter(itemSources?: string[]): { concreteSources: string[]; includeNone: boolean } {
    if (!itemSources || itemSources.length === 0) {
        return { concreteSources: [], includeNone: false };
    }
    const includeNone = itemSources.includes(NO_ITEM_SOURCE);
    const concreteSources = [...new Set(
        itemSources
            .filter((value) => value !== NO_ITEM_SOURCE)
            .map((value) => value.trim())
            .filter(Boolean)
    )];
    return { concreteSources, includeNone };
}

/** 构造抽题条件：限定错题本、掌握范围（按用户的已掌握阈值），可选按知识点标签、卷别分组、题型与来源 */
export function buildSourceWhere(userId: string, selection: ExamSelection, masteryThreshold = DEFAULT_MASTERY_THRESHOLD, accessibleSubjectIds: string[] = []): Prisma.ErrorItemWhereInput {
    const where: Prisma.ErrorItemWhereInput = {
        // 共享错题本中的题由所有者创建，按 userId 或已接受共享的错题本归属取题
        ...(accessibleSubjectIds.length > 0
            ? { OR: [{ userId }, { subjectId: { in: accessibleSubjectIds } }] }
            : { userId }),
        subjectId: { in: selection.subjectIds },
        shortId: { not: null },
    };
    // 与错题本复用同一套复习状态条件（显式按选中的状态取 OR，避免 SQLite 中 NOT 作用于可空列 masterySource 时漏掉 NULL 行）
    const masteryStatuses = resolveMasteryStatuses(selection.scope, selection.masteryStatuses);
    if (masteryStatuses.length === 1) {
        where.AND = [masteryStatusWhere(masteryStatuses[0], masteryThreshold)];
    } else if (masteryStatuses.length > 1 && masteryStatuses.length < MASTERY_STATUSES.length) {
        where.AND = [{
            OR: masteryStatuses.map((status) => masteryStatusWhere(status, masteryThreshold)),
        }];
    }
    if (selection.tagNames && selection.tagNames.length > 0) {
        where.tags = { some: { name: { in: selection.tagNames } } };
    }
    if (selection.paperLevelIds && selection.paperLevelIds.length > 0) {
        where.paperLevel = { in: selection.paperLevelIds };
    }
    // 题型多选：选 "none" 时包含未设置题型的题，与其他已选题型取 OR；未知题型 key 忽略
    if (selection.questionTypes && selection.questionTypes.length > 0) {
        const typeConditions: Prisma.ErrorItemWhereInput[] = [];
        const concreteTypes = selection.questionTypes.filter(
            (value) => value !== 'none' && (QUESTION_TYPES as readonly string[]).includes(value)
        );
        if (concreteTypes.length > 0) {
            typeConditions.push({ questionType: { in: concreteTypes } });
        }
        if (selection.questionTypes.includes('none')) {
            typeConditions.push({ questionType: null });
        }
        if (typeConditions.length > 0) {
            appendAndCondition(where, { OR: typeConditions });
        }
    }
    // 来源多选：具体来源按 in 精确匹配；选 "__none__" 时包含 source 为 null 或空字符串的题目
    const { concreteSources, includeNone } = parseItemSourceFilter(selection.itemSources);
    if (concreteSources.length > 0 || includeNone) {
        const sourceConditions: Prisma.ErrorItemWhereInput[] = [];
        if (concreteSources.length > 0) {
            sourceConditions.push({ source: { in: concreteSources } });
        }
        if (includeNone) {
            sourceConditions.push({ source: null }, { source: '' });
        }
        appendAndCondition(where, { OR: sourceConditions });
    }
    // 原题直出模式要求有题干；纯空白无法用 where 判断，在 selectSourceItems 中再过滤
    if (selection.requireQuestionText) {
        where.questionText = { not: null };
    }
    return where;
}

/** Fisher-Yates 洗牌后取前 count 个 */
export function sampleItems<T>(items: T[], count: number, random: () => number = Math.random): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, count);
}

/** 是否已出现在已有试卷中 */
function isInExam(item: { inExam?: boolean; examCount?: number }): number {
    if (typeof item.inExam === 'boolean') return item.inExam ? 1 : 0;
    return (item.examCount ?? 0) > 0 ? 1 : 0;
}

/** 优先抽练习次数少的题；同次数时优先从未进过试卷的题，仍相同时随机（先洗牌再稳定排序） */
export function pickLeastPracticed<T extends { practiceCount: number; inExam?: boolean; examCount?: number }>(items: T[], count: number, random: () => number = Math.random): T[] {
    return sampleItems(items, items.length, random)
        .sort((a, b) => a.practiceCount - b.practiceCount || isInExam(a) - isInExam(b))
        .slice(0, count);
}

/** 按所选知识点轮流分配题数；某一知识点题量不足时用其他候选题补齐 */
export function pickBalancedByTag<T extends { id: string; tags: { name: string }[]; knowledgePoints: string | null; practiceCount: number; inExam?: boolean }>(items: T[], tagNames: string[], count: number, pickRule: ExamPickRule = DEFAULT_EXAM_PICK_RULE): T[] {
    const picked: T[] = [];
    const pickedIds = new Set<string>();
    const base = Math.floor(count / tagNames.length);
    const extra = count % tagNames.length;
    tagNames.forEach((tag, index) => {
        const limit = base + (index < extra ? 1 : 0);
        const bucket = items.filter((item) => !pickedIds.has(item.id) && parseTagNames(item).includes(tag));
        const chosen = pickRule === 'random' ? sampleItems(bucket, limit) : pickLeastPracticed(bucket, limit);
        for (const item of chosen) {
            picked.push(item);
            pickedIds.add(item.id);
        }
    });
    if (picked.length < count) {
        const remaining = items.filter((item) => !pickedIds.has(item.id));
        const fill = pickRule === 'random'
            ? sampleItems(remaining, count - picked.length)
            : pickLeastPracticed(remaining, count - picked.length);
        picked.push(...fill);
    }
    return picked;
}

/**
 * 按用户指定的题号选题：只校验题目归属，按输入顺序返回。
 * 指定题号模式不应用范围、标签、卷别、题型、来源、上次作答结果与抽题规则。
 */
async function selectExplicitQuestionIds(userId: string, selection: ExamSelection) {
    const entries = parseQuestionIdEntries(selection.questionIds ?? []);
    if (entries.length === 0) return [];
    const { seqNos, shortIds, ids } = questionIdQueryParts(entries);
    const or: Prisma.ErrorItemWhereInput[] = [];
    if (seqNos.length > 0) or.push({ seqNo: { in: seqNos } });
    if (shortIds.length > 0) or.push({ shortId: { in: shortIds } });
    if (ids.length > 0) or.push({ id: { in: ids } });
    if (or.length === 0) return [];

    const rows = await prisma.errorItem.findMany({
        where: selection.accessibleSubjectIds?.length
            ? { AND: [{ OR: [{ userId }, { subjectId: { in: selection.accessibleSubjectIds } }] }, { OR: or }] }
            : { userId, OR: or },
        select: {
            id: true,
            shortId: true,
            seqNo: true,
            questionType: true,
            difficultyStars: true,
            questionText: selection.requireQuestionText === true,
            knowledgePoints: true,
            tags: { select: { name: true } },
            practiceRecords: {
                select: { result: true, isCorrect: true },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                take: 1,
            },
            _count: { select: { practiceRecords: true, examQuestions: true } },
        },
    });
    const items = orderByQuestionIds(rows, entries).map(({ _count, practiceRecords, tags, ...item }) => ({
        ...item,
        tags: tags ?? [],
        practiceCount: _count.practiceRecords,
        inExam: (_count.examQuestions ?? 0) > 0,
        lastAttempt: practiceRecords?.[0] ?? null,
    }));
    // 原题直出模式排除没有题干文字（空或纯空白）的题目
    return selection.requireQuestionText
        ? items.filter((item) => !!item.questionText?.trim())
        : items;
}

/** 按抽题规则选取原题，练习次数为该题的全部举一反三记录数，同次数优先选未出现在已有试卷中的题 */
export async function selectSourceItems(userId: string, selection: ExamSelection) {
    if (selection.questionIds && selection.questionIds.length > 0) {
        return selectExplicitQuestionIds(userId, selection);
    }
    const where = buildSourceWhere(userId, selection, await getMasteryThreshold(userId), selection.accessibleSubjectIds ?? []);
    if (selection.excludeIds && selection.excludeIds.length > 0) {
        where.id = { notIn: selection.excludeIds };
    }
    const candidates: Array<{
        id: string;
        shortId: string | null;
        questionType: string | null;
        difficultyStars: number | null;
        questionText: string | null;
        knowledgePoints: string | null;
        tags: { name: string }[];
        practiceRecords: { result: string | null; isCorrect: boolean | null }[];
        _count: { practiceRecords: number; examQuestions: number };
    }> = [];
    // 只有原题直出需要判断题干；标签、最近一次作答和计数都在每个小批次内读取。
    // 这样即使错题本超过 1000 道，也不会让 Prisma 把全部父级 ID 放进一次关联查询。
    // 使用主键游标而不是不断增加 offset，避免大错题本在后续分页中重复扫描，
    // 同时让一次选题过程中发生新增/删除时仍保持分页边界稳定。
    let cursor: { id: string } | undefined;
    for (;;) {
        const page = await prisma.errorItem.findMany({
            where,
            orderBy: { id: 'asc' },
            ...(cursor ? { cursor, skip: 1 } : {}),
            take: EXAM_SELECTION_RELATION_BATCH_SIZE,
            select: {
                id: true,
                shortId: true,
                questionType: true,
                difficultyStars: true,
                questionText: selection.requireQuestionText === true,
                knowledgePoints: true,
                tags: { select: { name: true } },
                practiceRecords: {
                    select: { result: true, isCorrect: true },
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                    take: 1,
                },
                _count: { select: { practiceRecords: true, examQuestions: true } },
            },
        });
        candidates.push(...page);
        if (page.length < EXAM_SELECTION_RELATION_BATCH_SIZE) break;
        cursor = { id: page[page.length - 1].id };
    }
    let items = candidates.map(({ _count, practiceRecords, tags, ...item }) => ({
        ...item,
        tags: tags ?? [],
        practiceCount: _count.practiceRecords,
        inExam: (_count.examQuestions ?? 0) > 0,
        lastAttempt: practiceRecords?.[0] ?? null,
    }));
    // 原题直出模式排除没有题干文字（空或纯空白）的题目
    if (selection.requireQuestionText) {
        items = items.filter((item) => !!item.questionText?.trim());
    }
    const lastResult = selection.lastResult ?? 'any';
    if (lastResult !== 'any') {
        items = items.filter((item) => {
            if (!item.lastAttempt) return false;
            const correct = item.lastAttempt.result === 'correct' || item.lastAttempt.isCorrect === true;
            const wrong = item.lastAttempt.result === 'wrong' || item.lastAttempt.isCorrect === false;
            return lastResult === 'correct' ? correct : wrong;
        });
    }
    const pickRule = selection.pickRule ?? DEFAULT_EXAM_PICK_RULE;
    const tagNames = selection.tagNames ?? [];
    if (selection.balanceByTag === true && tagNames.length > 0) {
        return pickBalancedByTag(items, tagNames, selection.count, pickRule);
    }
    return pickRule === 'random'
        ? sampleItems(items, selection.count)
        : pickLeastPracticed(items, selection.count);
}


export function parseTagNames(item: { tags: { name: string }[]; knowledgePoints: string | null }): string[] {
    if (item.tags.length > 0) {
        return item.tags.map((tag) => tag.name);
    }
    try {
        const parsed = JSON.parse(item.knowledgePoints || '[]');
        return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === 'string') : [];
    } catch {
        return [];
    }
}
