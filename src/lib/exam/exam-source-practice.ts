/**
 * 变式题（提升页）组卷来源（服务端）：从当前用户已生成的 PracticeQuestion 中，
 * 按错题本、知识点、难度与作答状态筛选出变式题，复用抽题规则与 A/B 平行卷分配。
 */
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { pickBalancedByTag, pickLeastPracticed, sampleItems } from "@/lib/exam/exam-selection";
import { DEFAULT_EXAM_PICK_RULE, EXAM_DIFFICULTIES } from "@/lib/exam/exam-types";
import type { ExamSelection } from "@/lib/exam/exam-types";

const MAX_CANDIDATES = 5000;

function normalizeTag(name: string): string {
    return name.trim().toLowerCase().replace(/[\s·・、,，;；:：()（）\-_/]+/g, "");
}

function matchesSelectedTags(questionTags: string[], selectedTags: string[]): boolean {
    if (selectedTags.length === 0) return true;
    const normalizedSelected = selectedTags.map(normalizeTag).filter(Boolean);
    const normalizedQuestion = questionTags.map(normalizeTag).filter(Boolean);
    return normalizedQuestion.some((tag) => normalizedSelected.some((selected) => (
        tag === selected
        || (tag.length >= 2 && selected.length >= 2 && (tag.includes(selected) || selected.includes(tag)))
    )));
}

function attemptOutcome(attempt: { result: string | null; isCorrect: boolean | null } | undefined): "correct" | "wrong" | null {
    if (!attempt) return null;
    if (attempt.result === "correct" || attempt.isCorrect === true) return "correct";
    if (attempt.result === "wrong" || attempt.isCorrect === false) return "wrong";
    return null;
}

/** 变式题选题结果，结构与错题本/真题库来源一致，可直接复用抽题与 A/B 卷逻辑 */
export interface PracticeExamSourceItem {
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

/**
 * 从当前用户的提升页历史变式题（PracticeQuestion）中选出组卷源题。
 */
export async function selectPracticeExamSourceItems(userId: string, selection: ExamSelection): Promise<PracticeExamSourceItem[]> {
    const sharedIds = selection.accessibleSubjectIds ?? [];
    const notebooks = await prisma.subject.findMany({
        where: sharedIds.length > 0
            ? { id: { in: selection.subjectIds }, OR: [{ userId }, { id: { in: sharedIds } }] }
            : { id: { in: selection.subjectIds }, userId },
        select: { id: true, name: true, subjectKey: true },
    });
    if (notebooks.length === 0) return [];

    const notebookIds = notebooks.map((notebook) => notebook.id);
    const notebookSubjectLabels = new Set(
        notebooks
            .flatMap((notebook) => [notebook.name, notebook.subjectKey])
            .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
            .map((value) => value.trim().toLowerCase()),
    );

    const where: Prisma.PracticeQuestionWhereInput = { userId };
    if (selection.excludeIds && selection.excludeIds.length > 0) {
        where.id = { notIn: selection.excludeIds };
    }
    if (selection.difficulty && (EXAM_DIFFICULTIES as readonly string[]).includes(selection.difficulty)) {
        where.difficulty = selection.difficulty;
    }

    const candidates = await prisma.practiceQuestion.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: MAX_CANDIDATES,
        select: {
            id: true,
            subject: true,
            difficulty: true,
            questionText: true,
            errorItemId: true,
            errorItem: {
                select: {
                    id: true,
                    subjectId: true,
                    shortId: true,
                    seqNo: true,
                    questionType: true,
                    difficultyStars: true,
                    knowledgePoints: true,
                    tags: { select: { name: true } },
                },
            },
            attempts: {
                select: { result: true, isCorrect: true, createdAt: true },
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            },
        },
    });

    const selectedTags = selection.tagNames ?? [];
    const practiceStatus = selection.practiceStatus ?? "all";
    const lastResult = selection.lastResult ?? "any";

    const items: PracticeExamSourceItem[] = [];
    for (const question of candidates) {
        if (!question.questionText.trim()) continue;

        // 优先按关联错题所属错题本匹配；原错题已删除时回退匹配变式题记录的学科名
        const matchedNotebook = question.errorItem?.subjectId
            ? notebookIds.includes(question.errorItem.subjectId)
            : Boolean(question.subject && notebookSubjectLabels.has(question.subject.trim().toLowerCase()));
        if (!matchedNotebook) continue;

        const tags = question.errorItem?.tags ?? [];
        if (!matchesSelectedTags(tags.map((tag) => tag.name), selectedTags)) continue;

        const latest = question.attempts[0];
        const outcome = attemptOutcome(latest);
        if (practiceStatus === "unattempted" && question.attempts.length > 0) continue;
        if (practiceStatus === "attempted" && question.attempts.length === 0) continue;
        if (practiceStatus === "correct" && outcome !== "correct") continue;
        if (practiceStatus === "wrong" && outcome !== "wrong") continue;
        if (lastResult === "correct" && outcome !== "correct") continue;
        if (lastResult === "wrong" && outcome !== "wrong") continue;

        items.push({
            id: question.id,
            shortId: question.errorItem?.shortId ?? question.id.slice(0, 6),
            seqNo: question.errorItem?.seqNo ?? null,
            questionType: question.errorItem?.questionType ?? null,
            difficultyStars: question.errorItem?.difficultyStars ?? null,
            questionText: question.questionText,
            knowledgePoints: question.errorItem?.knowledgePoints ?? null,
            tags,
            practiceCount: question.attempts.length,
            inExam: false,
            lastAttempt: latest
                ? { result: latest.result, isCorrect: latest.isCorrect }
                : { result: null, isCorrect: null },
        });
    }

    if (items.length === 0) return [];

    const pickRule = selection.pickRule ?? DEFAULT_EXAM_PICK_RULE;
    if (selection.balanceByTag === true && selectedTags.length > 0) {
        return pickBalancedByTag(items, selectedTags, selection.count, pickRule);
    }
    return pickRule === "random"
        ? sampleItems(items, selection.count)
        : pickLeastPracticed(items, selection.count);
}
