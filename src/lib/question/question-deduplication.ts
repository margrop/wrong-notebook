import type { Prisma } from '@prisma/client';
import { DEFAULT_QUESTION_DUPLICATE_THRESHOLD, duplicateQuestionSimilarity } from '@/lib/question/question-similarity';
import { duplicateCandidateLengthBounds, questionTextFingerprint } from '@/lib/question/question-fingerprint';
import type { QuestionTextFingerprint } from '@/lib/question/question-fingerprint';
import { translations } from '@/lib/translations';
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { syncErrorItemReviewSchedule } from "@/lib/review-due";

export interface ImportedQuestionContent {
    questionText?: string | null;
    ocrText?: string | null;
    answerText?: string | null;
    analysis?: string | null;
    wrongAnswerText?: string | null;
    mistakeAnalysis?: string | null;
    originalImageUrl?: string | null;
}

interface DuplicateQuestion {
    id: string;
    similarity: number;
}

export interface DuplicateQuestionCandidate {
    id: string;
    questionText: string | null;
    ocrText: string | null;
    /** 规范化题干哈希；旧数据尚未回填时为 null */
    normalizedHash?: string | null;
    /** 规范化题干长度；旧数据尚未回填时为 null */
    normalizedLength?: number | null;
}

export interface DuplicateCandidateSet {
    candidates: DuplicateQuestionCandidate[];
    threshold: number;
}

/** 分页加载当前用户的完整题库；不同错题本也参与判重，不受导入时间限制。 */
export async function loadDuplicateCandidates(
    client: Prisma.TransactionClient,
    userId: string,
): Promise<DuplicateCandidateSet> {
    const user = await client.user.findUnique({ where: { id: userId }, select: { questionDuplicateThreshold: true } });
    const threshold = user?.questionDuplicateThreshold ?? DEFAULT_QUESTION_DUPLICATE_THRESHOLD;
    if (threshold >= 100) return { candidates: [], threshold };

    const pageSize = 200;
    let cursor: string | undefined;
    const candidates: DuplicateQuestionCandidate[] = [];
    while (true) {
        const page = await client.errorItem.findMany({
            where: { userId },
            select: { id: true, questionText: true, ocrText: true, normalizedHash: true, normalizedLength: true },
            orderBy: { id: 'asc' },
            take: pageSize,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        candidates.push(...page);
        if (page.length < pageSize) break;
        cursor = page[page.length - 1].id;
    }
    return { candidates, threshold };
}

/** 候选题干规范化后的长度；旧数据没有存长度时现算，不影响按哈希命中。 */
function candidateNormalizedLength(candidate: DuplicateQuestionCandidate): number | null {
    if (typeof candidate.normalizedLength === 'number') return candidate.normalizedLength;
    const text = candidate.questionText?.trim() || candidate.ocrText?.trim();
    return text ? questionTextFingerprint(text, null)?.normalizedLength ?? null : null;
}

/** 在已经加载的候选集中比较一道题，供批量导入复用同一候选集。 */
export function findDuplicateInCandidates(
    content: ImportedQuestionContent,
    candidateSet: DuplicateCandidateSet,
    fingerprint?: QuestionTextFingerprint | null,
): DuplicateQuestion | null {
    const text = content.questionText?.trim() || content.ocrText?.trim();
    if (!text || candidateSet.threshold >= 100) return null;
    const normalized = fingerprint === undefined
        ? questionTextFingerprint(content.questionText, content.ocrText)
        : fingerprint;
    if (!normalized) return null;

    // 精确哈希命中即规范化文本相同，相似度必然是 1
    for (const candidate of candidateSet.candidates) {
        if (candidate.normalizedHash === normalized.normalizedHash) {
            return { id: candidate.id, similarity: 1 };
        }
    }

    const bounds = duplicateCandidateLengthBounds(normalized.normalizedLength, candidateSet.threshold);
    let bestMatch: DuplicateQuestion | null = null;
    for (const candidate of candidateSet.candidates) {
        const length = candidateNormalizedLength(candidate);
        if (length === null || length < bounds.min || length > bounds.max) continue;
        const candidateText = candidate.questionText?.trim() || candidate.ocrText?.trim();
        if (!candidateText) continue;
        const similarity = duplicateQuestionSimilarity(text, candidateText, candidateSet.threshold);
        if (similarity !== null && (!bestMatch || similarity > bestMatch.similarity)) {
            bestMatch = { id: candidate.id, similarity };
            if (similarity === 1) return bestMatch;
        }
    }
    return bestMatch;
}

/** 旧数据尚未写入指纹时按文本补写；用原生 UPDATE 避免触碰 updatedAt，保证后续查询命中索引。 */
async function backfillMissingFingerprints(
    client: Prisma.TransactionClient,
    candidates: DuplicateQuestionCandidate[],
): Promise<void> {
    for (const candidate of candidates) {
        if (candidate.normalizedHash !== null) continue;
        const fingerprint = questionTextFingerprint(candidate.questionText, candidate.ocrText);
        if (!fingerprint) continue;
        await client.$executeRaw`UPDATE "ErrorItem" SET "normalizedHash" = ${fingerprint.normalizedHash}, "normalizedLength" = ${fingerprint.normalizedLength} WHERE "id" = ${candidate.id}`;
        candidate.normalizedHash = fingerprint.normalizedHash;
        candidate.normalizedLength = fingerprint.normalizedLength;
    }
}

/**
 * 单题判重：先按规范化哈希精确命中，未命中时只按长度区间从 SQL 粗筛候选，避免全库拉取题干。
 * 旧数据尚未写入指纹（normalizedHash 为空）时仍纳入候选并就地回填，保证升级后的判重不漏题。
 */
export async function findDuplicateQuestion(
    client: Prisma.TransactionClient,
    userId: string,
    content: ImportedQuestionContent,
): Promise<DuplicateQuestion | null> {
    const user = await client.user.findUnique({ where: { id: userId }, select: { questionDuplicateThreshold: true } });
    const threshold = user?.questionDuplicateThreshold ?? DEFAULT_QUESTION_DUPLICATE_THRESHOLD;
    if (threshold >= 100) return null;

    const normalized = questionTextFingerprint(content.questionText, content.ocrText);
    if (!normalized) return null;

    const exact = await client.errorItem.findFirst({
        where: { userId, normalizedHash: normalized.normalizedHash },
        select: { id: true },
    });
    if (exact) return { id: exact.id, similarity: 1 };

    const bounds = duplicateCandidateLengthBounds(normalized.normalizedLength, threshold);
    const candidates = await client.errorItem.findMany({
        where: {
            userId,
            OR: [
                { normalizedLength: { gte: bounds.min, lte: bounds.max } },
                // 旧数据回填前按文本比较；回填后走长度索引
                { normalizedHash: null },
            ],
        },
        select: { id: true, questionText: true, ocrText: true, normalizedHash: true, normalizedLength: true },
        orderBy: { id: 'asc' },
    });
    await backfillMissingFingerprints(client, candidates);
    return findDuplicateInCandidates(content, { candidates, threshold }, normalized);
}

/** 与判重处于同一事务内，保存本次做错快照，原题内容和历史记录均保留。 */
export async function recordDuplicateQuestion(
    client: Prisma.TransactionClient,
    userId: string,
    duplicate: DuplicateQuestion,
    content: ImportedQuestionContent,
) {
    const existing = await client.errorItem.findFirstOrThrow({
        where: { id: duplicate.id, userId },
        include: { tags: true, subject: { select: { id: true, name: true } } },
    });
    const record = await client.practiceRecord.create({
        data: {
            userId,
            errorItemId: existing.id,
            subject: existing.subject?.name ?? null,
            result: 'wrong',
            isCorrect: false,
            source: 'duplicate_import',
            questionText: content.questionText?.trim() || content.ocrText?.trim() || existing.questionText,
            answerText: content.answerText || null,
            analysis: content.analysis || null,
            wrongAnswerText: content.wrongAnswerText || null,
            mistakeAnalysis: content.mistakeAnalysis || null,
            originalImageUrl: content.originalImageUrl || null,
        },
    });
    await syncErrorItemReviewSchedule(existing.id, undefined, client).catch(() => undefined);
    return {
        ...existing,
        duplicate: true as const,
        similarity: duplicate.similarity,
        mistakeRecorded: true as const,
        practiceRecordId: record.id,
        message: translations.zh.importFlow.duplicate,
    };
}

/** 判重与写入一起提交，并在进程内串行执行，避免同时导入的相同题目都判为新题或互相锁等待。 */
export function runQuestionImportTransaction<T>(operation: (client: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    // 与识别任务、多题批次的其他写入共用同一个进程内写入队列
    return runSerializedTransaction(operation);
}
