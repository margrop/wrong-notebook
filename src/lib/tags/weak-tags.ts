import { masteryStatusOf } from "@/lib/mastery-status";
import { computeRuleMastery } from "@/lib/mastery";
import { parseSubQuestions, subQuestionTagNames } from "@/lib/question/sub-questions";
import { parseSubResults } from "@/lib/question/sub-results";

/** 统计口径：整题沿用现有口径；按小问用逐问标签与逐问作答证据 */
export type WeakTagScope = 'item' | 'sub';

/** 一条参与小问口径统计的作答记录；整题口径不需要 */
export interface WeakTagPracticeEntry {
    result: string | null;
    difficulty?: string | null;
    subResults?: string | null;
    source?: string | null;
    createdAt?: Date | string | null;
}

/** 一条待聚合的错题记录（接口只 select 这些轻字段，不读题干、图片等大字段） */
export interface WeakTagSourceItem {
    id: string;
    subjectId: string | null;
    subjectName: string | null;
    masteryProbability: number | null;
    tags: { name: string; tagSet: string }[];
    /** result 非空的举一反三记录数 */
    practiceRecordCount: number;
    /** 最近 30 天的练习记录 result（已按调用方过滤 source='duplicate_import'） */
    recentResults: (string | null)[];
    /** 小问 JSON；小问口径使用 */
    subQuestions?: string | null;
    /** 错题本标签体系；小问标签按此归组 */
    subjectTagSet?: string | null;
    /** 小问口径的全量作答记录（含逐问结果）；整题口径不需要 */
    practiceHistory?: WeakTagPracticeEntry[];
}

/** 一组（同学科、同体系、同名标签）聚合结果 */
export interface WeakTagGroup {
    tag: string;
    tagSet: string;
    subjectId: string | null;
    subjectName: string;
    /** 该组范围内错题总数 */
    total: number;
    /** 待复习 + 复习中的错题数（不含已掌握） */
    unmastered: number;
    /** 近 30 天已作答次数（result 为 correct/wrong） */
    recentAttempted: number;
    /** 近 30 天答对次数 */
    recentCorrect: number;
    /** 近期错误率：1 - recentCorrect/recentAttempted，无记录视为 1 */
    recentErrorRate: number;
}

/** 接口返回的单个条目 */
export interface WeakTagEntry extends WeakTagGroup {
    /** 未掌握占比 0~1，用于进度条 */
    unmasteredRatio: number;
}

export interface BuildWeakTagsOptions {
    /** 用户已掌握阈值（百分比） */
    masteryThreshold: number;
    /** 统计口径，缺省整题 */
    scope?: WeakTagScope;
    /** 小问口径的近期窗口起点/终点（含起点，不含终点） */
    recentStart?: Date;
    recentEnd?: Date;
}

function isAttemptedResult(result: string | null): result is 'correct' | 'wrong' {
    return result === 'correct' || result === 'wrong';
}

function groupKey(subjectId: string | null, tagSet: string, tagName: string): string {
    return JSON.stringify([subjectId, tagSet, tagName]);
}

/** 按整题口径把一批错题累加进分组表 */
function accumulateItemTags(
    grouped: Map<string, WeakTagGroup>,
    items: WeakTagSourceItem[],
    masteryThreshold: number,
): void {
    for (const item of items) {
        const status = masteryStatusOf(item.practiceRecordCount, item.masteryProbability, masteryThreshold);
        const isUnmastered = status !== 'mastered';
        let recentAttempted = 0;
        let recentCorrect = 0;
        for (const record of item.recentResults) {
            if (isAttemptedResult(record)) {
                recentAttempted += 1;
                if (record === 'correct') recentCorrect += 1;
            }
        }
        for (const tag of item.tags) {
            const key = groupKey(item.subjectId, tag.tagSet, tag.name);
            const entry = grouped.get(key);
            if (entry) {
                entry.total += 1;
                if (isUnmastered) entry.unmastered += 1;
                entry.recentAttempted += recentAttempted;
                entry.recentCorrect += recentCorrect;
            } else {
                grouped.set(key, {
                    tag: tag.name,
                    tagSet: tag.tagSet,
                    subjectId: item.subjectId,
                    subjectName: item.subjectName ?? 'Unknown',
                    total: 1,
                    unmastered: isUnmastered ? 1 : 0,
                    recentAttempted,
                    recentCorrect,
                    recentErrorRate: 0,
                });
            }
        }
    }
}

/** 按分组表生成排序后的前 limit 条 */
function finalizeWeakTags(grouped: Map<string, WeakTagGroup>, limit: number): WeakTagEntry[] {
    const list: WeakTagGroup[] = [];
    for (const entry of grouped.values()) {
        if (entry.unmastered <= 0) continue;
        entry.recentErrorRate = entry.recentAttempted > 0
            ? 1 - entry.recentCorrect / entry.recentAttempted
            : 1;
        list.push(entry);
    }

    list.sort((a, b) =>
        b.unmastered - a.unmastered
        || b.recentErrorRate - a.recentErrorRate
        || b.total - a.total
        || a.tag.localeCompare(b.tag, 'zh'),
    );

    return list.slice(0, limit).map(entry => ({
        ...entry,
        unmasteredRatio: entry.total > 0 ? entry.unmastered / entry.total : 0,
    }));
}

/** 可增量累加的薄弱知识点聚合器：调用方按批 add，最后 result，避免攒全量错题数组 */
export interface WeakTagAccumulator {
    add(items: WeakTagSourceItem[]): void;
    result(limit?: number): WeakTagEntry[];
}

/**
 * 创建薄弱知识点聚合器。
 * 排序：unmastered 降序 → 近期错误率降序 → total 降序 → 标签名（中文按拼音）。
 * 调用方负责：错题已按创建时间范围与学科筛选、recentResults 已限定在近 30 天且排除 duplicate_import。
 */
export function createWeakTagAccumulator(options: BuildWeakTagsOptions): WeakTagAccumulator {
    const grouped = new Map<string, WeakTagGroup>();
    const scope = options.scope ?? 'item';
    return {
        add(items) {
            if (scope === 'sub') accumulateSubTags(grouped, items, options);
            else accumulateItemTags(grouped, items, options.masteryThreshold);
        },
        result(limit = 10) {
            return finalizeWeakTags(grouped, limit);
        },
    };
}

/** 一次性聚合：等价于创建聚合器、add 全部条目后再 result */
export function buildWeakTags(
    items: WeakTagSourceItem[],
    options: BuildWeakTagsOptions,
    limit = 10,
): WeakTagEntry[] {
    const accumulator = createWeakTagAccumulator(options);
    accumulator.add(items);
    return accumulator.result(limit);
}

interface SubTagSource {
    name: string;
    /** 小问序号；整题标签回退时为空，按整题结果计入所有小问 */
    index: number | null;
}

/** 取一道错题参与小问口径的标签来源：优先逐问标签，旧数据没有小问标签时回退整题标签 */
function subTagSourcesOf(item: WeakTagSourceItem): SubTagSource[] {
    const fromSubQuestions = parseSubQuestions(item.subQuestions)
        .flatMap((question) => subQuestionTagNames(question)
            .map((name) => ({ name, index: question.index })));
    if (fromSubQuestions.length > 0) return fromSubQuestions;
    return item.tags.map((tag) => ({ name: tag.name, index: null }));
}

/** 取该小问标签所属体系：优先错题本体系，其次同名整题标签，最后默认体系 */
function subTagSetOf(item: WeakTagSourceItem, name: string): string {
    return item.subjectTagSet || item.tags.find((tag) => tag.name === name)?.tagSet || 'default';
}

/** 一条记录对该标签的作答结果：有逐问结果时只认对应小问；旧记录无逐问结果时沿用整题结果 */
function subResultOfRecord(record: WeakTagPracticeEntry, index: number | null): string | null {
    if (index === null) return record.result;
    const subResults = parseSubResults(record.subResults);
    if (subResults.length === 0) return record.result;
    return subResults.find((result) => result.index === index)?.result ?? null;
}

function recordTime(record: WeakTagPracticeEntry): number | null {
    if (!record.createdAt) return null;
    const value = record.createdAt instanceof Date ? record.createdAt : new Date(record.createdAt);
    return Number.isNaN(value.getTime()) ? null : value.getTime();
}

/**
 * 按小问口径聚合：知识点只统计自身小问的作答证据，整题做错不会套到其他做对的小问。
 * 无逐问标签的旧数据回退整题标签与整题结果，保证历史统计不回退。
 */
function accumulateSubTags(
    grouped: Map<string, WeakTagGroup>,
    items: WeakTagSourceItem[],
    options: BuildWeakTagsOptions,
): void {
    const { masteryThreshold, recentStart, recentEnd } = options;
    const recentStartMs = recentStart?.getTime() ?? null;
    const recentEndMs = recentEnd?.getTime() ?? null;

    for (const item of items) {
        const sources = subTagSourcesOf(item);
        const byName = new Map<string, SubTagSource[]>();
        for (const source of sources) {
            const list = byName.get(source.name);
            if (list) list.push(source);
            else byName.set(source.name, [source]);
        }

        for (const [name, tagSources] of byName) {
            const tagSet = subTagSetOf(item, name);
            const history: { result: 'correct' | 'wrong' | 'not_attempted'; difficulty: string | null }[] = [];
            let recentAttempted = 0;
            let recentCorrect = 0;
            for (const record of item.practiceHistory ?? []) {
                if (record.source === 'duplicate_import') continue;
                const time = recordTime(record);
                const isRecent = time !== null
                    && (recentStartMs === null || time >= recentStartMs)
                    && (recentEndMs === null || time < recentEndMs);
                for (const source of tagSources) {
                    const result = subResultOfRecord(record, source.index);
                    if (result === 'correct' || result === 'wrong' || result === 'not_attempted') {
                        history.push({ result, difficulty: record.difficulty ?? null });
                    }
                    if (isRecent && isAttemptedResult(result)) {
                        recentAttempted += 1;
                        if (result === 'correct') recentCorrect += 1;
                    }
                }
            }
            const probability = computeRuleMastery(history);
            const isUnmastered = masteryStatusOf(history.length, probability, masteryThreshold) !== 'mastered';
            const key = groupKey(item.subjectId, tagSet, name);
            const entry = grouped.get(key);
            if (entry) {
                entry.total += 1;
                if (isUnmastered) entry.unmastered += 1;
                entry.recentAttempted += recentAttempted;
                entry.recentCorrect += recentCorrect;
            } else {
                grouped.set(key, {
                    tag: name,
                    tagSet,
                    subjectId: item.subjectId,
                    subjectName: item.subjectName ?? 'Unknown',
                    total: 1,
                    unmastered: isUnmastered ? 1 : 0,
                    recentAttempted,
                    recentCorrect,
                    recentErrorRate: 0,
                });
            }
        }
    }
}
