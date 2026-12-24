/** 组卷共享的常量与类型定义，供 exam.ts 与各子模块引用。 */
import { MASTERY_STATUSES } from '@/lib/mastery-status';
import type { MasteryStatus } from '@/lib/mastery-status';

export const EXAM_SCOPES = ['unmastered', 'mastered', 'all'] as const;
export type ExamScope = typeof EXAM_SCOPES[number];

/** 去重并按固定顺序（待复习 / 复习中 / 已掌握）规范化掌握状态列表 */
export function normalizeMasteryStatuses(statuses: readonly MasteryStatus[]): MasteryStatus[] {
    const selected = new Set(statuses);
    return MASTERY_STATUSES.filter((status) => selected.has(status));
}

/** 根据传入的掌握状态多选或旧版 scope 解析出有效过滤状态；返回空数组表示不限制（全部） */
export function resolveMasteryStatuses(scope: ExamScope, masteryStatuses?: readonly MasteryStatus[]): MasteryStatus[] {
    if (masteryStatuses !== undefined) {
        const normalized = normalizeMasteryStatuses(masteryStatuses);
        return normalized.length === MASTERY_STATUSES.length ? [] : normalized;
    }
    if (scope === 'unmastered') return ['new', 'reviewing'];
    if (scope === 'mastered') return ['mastered'];
    return [];
}

/** 由掌握状态多选回推兼容用的旧版 scope 字段 */
export function deriveScopeFromMasteryStatuses(masteryStatuses: readonly MasteryStatus[]): ExamScope {
    const normalized = normalizeMasteryStatuses(masteryStatuses);
    if (normalized.length === 0 || normalized.length === MASTERY_STATUSES.length) return 'all';
    if (normalized.length === 1 && normalized[0] === 'mastered') return 'mastered';
    if (normalized.every((status) => status === 'new' || status === 'reviewing')) return 'unmastered';
    return 'all';
}
export const EXAM_DIFFICULTIES = ['easy', 'medium', 'hard', 'harder'] as const;
export type ExamDifficulty = typeof EXAM_DIFFICULTIES[number];
/** 组卷模式：generate 举一反三新题（默认）/ original 原题直出 */
export const EXAM_MODES = ['generate', 'original'] as const;
export type ExamMode = typeof EXAM_MODES[number];
/** 抽题规则：优先练习较少的题目（默认）/ 完全随机 */
export const EXAM_PICK_RULES = ['least_practiced', 'random'] as const;
export type ExamPickRule = typeof EXAM_PICK_RULES[number];
/** 按上次作答结果筛选：any 不限 / correct 上次答对 / wrong 上次答错（未作答不算任一） */
export const EXAM_LAST_RESULTS = ['any', 'correct', 'wrong'] as const;
export type ExamLastResult = typeof EXAM_LAST_RESULTS[number];
/** 变式题（提升页）作答状态筛选：all 不限 / unattempted 未作答 / attempted 已作答 / wrong 上次答错 / correct 上次答对 */
export const EXAM_PRACTICE_STATUSES = ['all', 'unattempted', 'attempted', 'wrong', 'correct'] as const;
export type ExamPracticeStatus = typeof EXAM_PRACTICE_STATUSES[number];
export const DEFAULT_EXAM_PICK_RULE: ExamPickRule = 'least_practiced';
export const MAX_EXAM_QUESTIONS = 50;
/** 错题/题库来源多选中的「未设置」占位值（与真实来源文本区分） */
export const NO_ITEM_SOURCE = '__none__';

export interface ExamSelection {
    subjectIds: string[];
    tagNames?: string[];
    paperLevelIds?: string[];
    /** 题型多选过滤：标准题型 key，"none" 表示未设置题型；缺省/空数组不限制 */
    questionTypes?: string[];
    /** 题目来源（ErrorItem.source / BankQuestion.source）多选过滤；"__none__" 表示未设置来源；缺省/空数组不限制 */
    itemSources?: string[];
    /** 真题库年级多选过滤（1–12，对应一年级到高三）；缺省或空数组不限制 */
    grades?: number[];
    scope: ExamScope;
    /** 掌握状态多选过滤（待复习 / 复习中 / 已掌握）；空数组表示不限制，缺省时回退 scope */
    masteryStatuses?: MasteryStatus[];
    count: number;
    pickRule?: ExamPickRule;
    /** 只抽上次答对或答错的题；未作答的题不参与 */
    lastResult?: ExamLastResult;
    /** 变式题（提升页）作答状态过滤 */
    practiceStatus?: ExamPracticeStatus;
    /** 按所选知识点均衡分配题数，避免单一标签占满整卷 */
    balanceByTag?: boolean;
    /** 原题直出模式要求题目必须有题干文字 */
    requireQuestionText?: boolean;
    /** 选题来源 key，缺省为默认错题本来源（见 exam-sources.ts 的 DEFAULT_EXAM_SOURCE） */
    source?: string;
    /** 举一反三模式的难度；真题库选题按难度星级筛选时使用，原题直出为空 */
    difficulty?: string;
    /** 排除已选的原题 ID（A/B 卷平行组卷时避免两卷题目重复） */
    excludeIds?: string[];
    /**
     * 当前账号已接受共享的错题本 ID。组卷时按 userId 或这些共享错题本取题，
     * 由调用方在验证 subjectIds 可访问后传入；为空时保持只取自己的错题。
     */
    accessibleSubjectIds?: string[];
    /**
     * 指定题号（流水号、6 位短 ID 或 CUID）。提供时按输入顺序出题，
     * 忽略范围、知识点、卷别、题型、来源与抽题规则，count 由调用方按题号数量设置。
     */
    questionIds?: string[];
}

/** 解析单题的有效出题方式：单题 mode 优先，旧数据回退整卷 mode */
export function resolveQuestionMode(questionMode: string | null | undefined, paperMode: ExamMode): ExamMode {
    return questionMode === 'original' || questionMode === 'generate' ? questionMode : paperMode;
}

/** 解析单题变式的有效难度：单题 difficulty 优先，回退整卷 difficulty，原题卷默认 medium */
export function resolveQuestionDifficulty(
    questionDifficulty: string | null | undefined,
    paperDifficulty: string | null | undefined,
): ExamDifficulty {
    if (questionDifficulty && (EXAM_DIFFICULTIES as readonly string[]).includes(questionDifficulty)) {
        return questionDifficulty as ExamDifficulty;
    }
    if (paperDifficulty && (EXAM_DIFFICULTIES as readonly string[]).includes(paperDifficulty)) {
        return paperDifficulty as ExamDifficulty;
    }
    return 'medium';
}

/** 汇总试卷内原题与变式题数量，判断是否为混合卷 */
export function summarizePaperModes(
    questions: readonly { mode?: string | null }[],
    paperMode: ExamMode,
): { originalCount: number; generateCount: number; isMixed: boolean } {
    let originalCount = 0;
    let generateCount = 0;
    for (const question of questions) {
        if (resolveQuestionMode(question.mode, paperMode) === 'original') originalCount += 1;
        else generateCount += 1;
    }
    return { originalCount, generateCount, isMixed: originalCount > 0 && generateCount > 0 };
}
