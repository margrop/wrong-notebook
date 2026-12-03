import { z } from "zod";
import { MAX_SUB_QUESTIONS } from "@/lib/question/sub-questions";
import type { PracticeResult } from "@/types/api";

/**
 * 按小问记录的作答与批改结果。
 * 每条作答记录存一份 subResults JSON，整题的 result/isCorrect/score 由各小问汇总，
 * 统计与掌握概率仍读取整题汇总字段，兼容旧记录。
 */

export const SUB_RESULT_VALUES = ['correct', 'wrong', 'not_attempted'] as const;
/** 单个小问得分上限，与试卷单题分值上限一致 */
export const MAX_SUB_RESULT_SCORE = 1000;
export const MAX_SUB_RESULT_TEXT_LENGTH = 5000;

export interface SubQuestionResult {
    /** 小问序号，与 ErrorItem.subQuestions 的 index 对应 */
    index: number;
    result: PracticeResult;
    /** 该小问得分（0~1000，最多一位小数）；未设分值时为空 */
    score: number | null;
    /** 该小问的作答原文，用于留档核对 */
    wrongAnswerText: string | null;
    /** 该小问的错因或评语 */
    mistakeAnalysis: string | null;
}

/** 分值最多一位小数（如 2.5）；0 表示该小问未得分 */
export function normalizeSubResultScore(value: unknown): number | null {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    if (value < 0 || value > MAX_SUB_RESULT_SCORE) return null;
    if (Math.abs(value * 10 - Math.round(value * 10)) > 1e-6) return null;
    return Math.round(value * 10) / 10;
}

const SubQuestionResultSchema = z.object({
    index: z.coerce.number().int().min(1).max(MAX_SUB_QUESTIONS),
    result: z.enum(SUB_RESULT_VALUES),
    score: z.unknown().optional(),
    wrongAnswerText: z.string().max(MAX_SUB_RESULT_TEXT_LENGTH).nullable().optional(),
    mistakeAnalysis: z.string().max(MAX_SUB_RESULT_TEXT_LENGTH).nullable().optional(),
});

function normalizeOne(value: unknown): SubQuestionResult | null {
    const parsed = SubQuestionResultSchema.safeParse(value);
    if (!parsed.success) return null;
    return {
        index: parsed.data.index,
        result: parsed.data.result,
        score: normalizeSubResultScore(parsed.data.score),
        wrongAnswerText: parsed.data.wrongAnswerText?.trim() || null,
        mistakeAnalysis: parsed.data.mistakeAnalysis?.trim() || null,
    };
}

/**
 * 规范化小问结果列表：按序号排序、去重（保留首次出现），忽略非法项。
 * 提供 questions 时只保留对应序号，便于把客户端提交的结果对齐到当前小问边界。
 */
export function normalizeSubResults(value: unknown, questions?: { index: number }[]): SubQuestionResult[] {
    if (typeof value === 'string') return parseSubResults(value, questions);
    if (!Array.isArray(value)) return [];
    const allowed = questions ? new Set(questions.map((question) => question.index)) : null;
    const seen = new Set<number>();
    return value
        .flatMap((item) => {
            const result = normalizeOne(item);
            if (!result || seen.has(result.index) || (allowed && !allowed.has(result.index))) return [];
            seen.add(result.index);
            return [result];
        })
        .sort((a, b) => a.index - b.index);
}

/** 解析数据库或备份中的小问结果 JSON；空值、非法 JSON 返回空数组 */
export function parseSubResults(raw: string | null | undefined, questions?: { index: number }[]): SubQuestionResult[] {
    if (!raw) return [];
    try {
        return normalizeSubResults(JSON.parse(raw), questions);
    } catch {
        return [];
    }
}

/** 备份导入校验：格式不合法时按无小问结果处理，旧版备份不报错 */
export function normalizeStoredSubResults(raw: unknown): string | null {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    return serializeSubResults(raw);
}

/** 序列化为数据库字段；没有小问结果时写 null，旧整题记录保持原行为 */
export function serializeSubResults(value: unknown): string | null {
    const results = normalizeSubResults(value);
    return results.length > 0 ? JSON.stringify(results) : null;
}

/** 缺少结果的小问序号；用于校验客户端是否标记了每个小问 */
export function missingSubQuestionIndexes(results: SubQuestionResult[], questions: { index: number }[]): number[] {
    const recorded = new Set(results.map((result) => result.index));
    return questions.map((question) => question.index).filter((index) => !recorded.has(index));
}

/**
 * 汇总整题结果：
 * - 全部做对 → correct；
 * - 全部不会做 → not_attempted；
 * - 其余（含部分做对、部分做错）→ wrong。
 * 各小问的细粒度结果仍保留，供按小问统计使用。
 */
export function aggregateSubResults(results: SubQuestionResult[]): PracticeResult | null {
    if (results.length === 0) return null;
    if (results.every((result) => result.result === 'correct')) return 'correct';
    if (results.every((result) => result.result === 'not_attempted')) return 'not_attempted';
    return 'wrong';
}

/** 各小问得分之和；没有任何小问设分值时返回 null */
export function sumSubResultScores(results: SubQuestionResult[]): number | null {
    const scores = results.map((result) => result.score).filter((score): score is number => score !== null);
    if (scores.length === 0) return null;
    return Math.round(scores.reduce((total, score) => total + score, 0) * 10) / 10;
}

/** 由各小问结果推导整题汇总字段 */
export function deriveSubResultOutcome(results: SubQuestionResult[]): {
    result: PracticeResult;
    isCorrect: boolean;
    score: number | null;
} {
    const result = aggregateSubResults(results) ?? 'wrong';
    return {
        result,
        isCorrect: result === 'correct',
        score: sumSubResultScores(results),
    };
}
