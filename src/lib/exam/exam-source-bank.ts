/**
 * 真题库组卷来源（服务端）：按所选错题本的学段/学科、知识点、题型与难度，
 * 从全站共享真题库选出原题。题库没有掌握度与练习记录，范围与上次作答结果不参与筛选。
 */
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseItemSourceFilter, pickBalancedByTag, pickLeastPracticed, sampleItems } from "@/lib/exam/exam-selection";
import { DEFAULT_EXAM_PICK_RULE } from "@/lib/exam/exam-types";
import type { ExamSelection } from "@/lib/exam/exam-types";
import { QUESTION_TYPES } from "@/lib/question/question-type";
import { composeBankQuestionText } from "@/lib/question-bank/import";

/** 单次选题最多读取的题库题目数；题库单包上限 5000 题 */
const MAX_CANDIDATES = 5000;

const DIFFICULTY_STARS: Record<string, number[]> = {
    easy: [1, 2],
    medium: [3],
    hard: [4],
    harder: [5],
};

/** 知识点名称归一化：去空格与常见分隔符，便于题库标签与所选标签比对 */
function normalizeTag(name: string): string {
    return name.trim().toLowerCase().replace(/[\s·・、,，;；:：()（）\-_/]+/g, "");
}

function parsePoints(raw: string | null): string[] {
    try {
        const parsed: unknown = JSON.parse(raw || '[]');
        return Array.isArray(parsed) ? parsed.filter((point): point is string => typeof point === 'string') : [];
    } catch {
        return [];
    }
}

/** 题库知识点是否与所选标签同名或存在包含关系（与真题库选题规则一致） */
function matchesSelectedTag(questionPoints: string[], selectedTags: string[]): boolean {
    if (selectedTags.length === 0) return true;
    const normalizedSelected = selectedTags.map(normalizeTag).filter(Boolean);
    const normalizedQuestion = questionPoints.map(normalizeTag).filter(Boolean);
    return normalizedQuestion.some((questionPoint) => normalizedSelected.some((selected) => (
        questionPoint === selected
        || (questionPoint.length >= 2 && selected.length >= 2
            && (questionPoint.includes(selected) || selected.includes(questionPoint)))
    )));
}

/** 题库选题结果，结构与错题来源一致，便于复用抽题规则与 A/B 卷分配 */
export interface BankExamSourceItem {
    id: string;
    shortId: string | null;
    seqNo: number | null;
    questionType: string | null;
    difficultyStars: number | null;
    questionText: string | null;
    knowledgePoints: string | null;
    tags: { name: string }[];
    practiceCount: number;
    inExam: boolean;
    lastAttempt: { result: string | null; isCorrect: boolean | null };
}

/** 根据所选错题本的学段与学科生成真题库查询范围（无学科 key 的旧错题本匹配同学段全部学科） */
export function buildBankScopeConditions(notebooks: { stage: string; subjectKey: string | null }[]): Prisma.BankQuestionWhereInput[] {
    const scopeConditions: Prisma.BankQuestionWhereInput[] = [];
    const seenScopes = new Set<string>();
    for (const notebook of notebooks) {
        const key = `${notebook.stage}:${notebook.subjectKey ?? ''}`;
        if (seenScopes.has(key)) continue;
        seenScopes.add(key);
        scopeConditions.push(notebook.subjectKey
            ? { stage: notebook.stage, subjectKey: notebook.subjectKey }
            : { stage: notebook.stage });
    }
    return scopeConditions;
}

/**
 * 从共享真题库选出组卷源题。
 * 只使用错题本的学段与学科限定题库范围；题库没有掌握度，scope 与 lastResult 不参与筛选。
 */
export async function selectBankExamSourceItems(userId: string, selection: ExamSelection): Promise<BankExamSourceItem[]> {
    const sharedIds = selection.accessibleSubjectIds ?? [];
    const notebooks = await prisma.subject.findMany({
        where: sharedIds.length > 0
            ? { id: { in: selection.subjectIds }, OR: [{ userId }, { id: { in: sharedIds } }] }
            : { id: { in: selection.subjectIds }, userId },
        select: { stage: true, subjectKey: true },
    });
    if (notebooks.length === 0) return [];

    const scopeConditions = buildBankScopeConditions(notebooks);

    const where: Prisma.BankQuestionWhereInput = { OR: scopeConditions };
    if (selection.excludeIds && selection.excludeIds.length > 0) {
        where.id = { notIn: selection.excludeIds };
    }
    if (selection.difficulty && DIFFICULTY_STARS[selection.difficulty]) {
        where.difficultyStars = { in: DIFFICULTY_STARS[selection.difficulty] };
    }
    const validGrades = [...new Set((selection.grades ?? []).filter((grade) => Number.isInteger(grade) && grade >= 1 && grade <= 12))];
    if (validGrades.length > 0) {
        where.grade = { in: validGrades };
    }

    const andConditions: Prisma.BankQuestionWhereInput[] = [];
    const concreteTypes = (selection.questionTypes ?? []).filter(
        (value) => value !== 'none' && (QUESTION_TYPES as readonly string[]).includes(value)
    );
    if (concreteTypes.length > 0 || selection.questionTypes?.includes('none')) {
        const typeConditions: Prisma.BankQuestionWhereInput[] = [];
        if (concreteTypes.length > 0) typeConditions.push({ questionType: { in: concreteTypes } });
        if (selection.questionTypes?.includes('none')) typeConditions.push({ questionType: null });
        andConditions.push({ OR: typeConditions });
    }
    const { concreteSources, includeNone } = parseItemSourceFilter(selection.itemSources);
    if (concreteSources.length > 0 || includeNone) {
        const sourceConditions: Prisma.BankQuestionWhereInput[] = [];
        if (concreteSources.length > 0) sourceConditions.push({ source: { in: concreteSources } });
        if (includeNone) sourceConditions.push({ source: null }, { source: '' });
        andConditions.push({ OR: sourceConditions });
    }
    if (andConditions.length > 0) {
        where.AND = andConditions;
    }

    const candidates = await prisma.bankQuestion.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        take: MAX_CANDIDATES,
        select: {
            id: true,
            externalId: true,
            text: true,
            material: true,
            optionsJson: true,
            knowledgePoints: true,
            difficultyStars: true,
            questionType: true,
            grade: true,
            semester: true,
        },
    });

    const selectedTags = selection.tagNames ?? [];
    const items: BankExamSourceItem[] = candidates
        .filter((question) => matchesSelectedTag(parsePoints(question.knowledgePoints), selectedTags))
        .map((question) => ({
            id: question.id,
            // 题库没有 6 位短 ID；来源编号优先用题库包内的稳定题号，其次用 ID 前缀
            shortId: question.externalId?.trim() || question.id.slice(0, 6),
            seqNo: null,
            questionType: question.questionType,
            difficultyStars: question.difficultyStars,
            questionText: composeBankQuestionText(question),
            knowledgePoints: question.knowledgePoints,
            tags: parsePoints(question.knowledgePoints).map((name) => ({ name })),
            practiceCount: 0,
            inExam: false,
            // 题库没有作答记录；仍给出与错题来源一致的空结果结构，避免抽题规则读到 null
            lastAttempt: { result: null, isCorrect: null },
        }));

    if (items.length === 0) return [];

    const pickRule = selection.pickRule ?? DEFAULT_EXAM_PICK_RULE;
    if (selection.balanceByTag === true && selectedTags.length > 0) {
        return pickBalancedByTag(items, selectedTags, selection.count, pickRule);
    }
    return pickRule === 'random'
        ? sampleItems(items, selection.count)
        : pickLeastPracticed(items, selection.count);
}
