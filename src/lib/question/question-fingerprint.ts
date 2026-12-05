import "server-only";

import { createHash } from "node:crypto";
import { normalizeQuestionText } from "@/lib/question/question-similarity";

/** 规范化题干指纹：精确哈希用于 O(1) 判重，长度用于 SQL 粗筛相似候选。 */
export interface QuestionTextFingerprint {
    normalizedHash: string;
    normalizedLength: number;
}

/**
 * 按判重口径（题干优先、其次 OCR 文本）计算规范化题干指纹。
 * 空题干或规范化后无内容时返回 null；新增/修改题目时写入 ErrorItem，判重时用同一函数。
 */
export function questionTextFingerprint(
    questionText: string | null | undefined,
    ocrText: string | null | undefined,
): QuestionTextFingerprint | null {
    const text = questionText?.trim() || ocrText?.trim();
    if (!text) return null;
    const normalized = normalizeQuestionText(text);
    if (!normalized) return null;
    return {
        normalizedHash: createHash("sha256").update(normalized).digest("hex"),
        normalizedLength: normalized.length,
    };
}

/** 按相似度阈值把题干长度换算成候选长度区间，供 SQL 粗筛；越界候选题不必拉入内存。 */
export function duplicateCandidateLengthBounds(length: number, threshold: number): { min: number; max: number } {
    const allowance = (100 - threshold) / 100;
    return {
        min: Math.max(1, Math.floor(length * (1 - allowance))),
        max: Math.ceil(length / (1 - allowance)),
    };
}
