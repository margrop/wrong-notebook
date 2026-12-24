import { ERROR_ITEMS_EXAM_SOURCE, EXAM_SOURCE_KEYS } from "@/lib/exam/exam-source-keys";
import { deriveScopeFromMasteryStatuses, normalizeMasteryStatuses, resolveMasteryStatuses } from "@/lib/exam/exam-types";
import { MASTERY_STATUSES } from "@/lib/mastery-status";
import type { MasteryStatus } from "@/lib/mastery-status";
import type { ExamMode, ExamPickRule, ExamScope } from "@/types/api";
import type { ExamSourceKey } from "@/lib/exam/exam-source-keys";

/** 组卷表单在本机浏览器中记住的偏好；科目、标签等每次不同的条件不保存 */
export const EXAM_FORM_PREFERENCES_STORAGE_KEY = "exam-form-preferences";

export const EXAM_FORM_SOURCES = EXAM_SOURCE_KEYS;
export const EXAM_FORM_SCOPES: readonly ExamScope[] = ["unmastered", "mastered", "all"];
export const EXAM_FORM_MASTERY_STATUSES: readonly MasteryStatus[] = MASTERY_STATUSES;
export const EXAM_FORM_PICK_RULES: readonly ExamPickRule[] = ["least_practiced", "random"];
export const EXAM_FORM_MODES: readonly ExamMode[] = ["generate", "original"];
export const EXAM_FORM_DIFFICULTIES = ["easy", "medium", "hard", "harder"] as const;
export const EXAM_FORM_LAST_RESULTS = ["any", "correct", "wrong"] as const;
export const EXAM_FORM_PRACTICE_STATUSES = ["all", "unattempted", "wrong", "correct"] as const;
export type ExamFormPracticeStatus = typeof EXAM_FORM_PRACTICE_STATUSES[number];
export type ExamFormPracticeDifficulty = "" | ExamFormDifficulty;
export type ExamFormLastResult = typeof EXAM_FORM_LAST_RESULTS[number];
export type ExamFormDifficulty = typeof EXAM_FORM_DIFFICULTIES[number];
export const EXAM_FORM_MAX_COUNT = 50;

export interface ExamFormPreferences {
    mode: ExamMode;
    source: ExamSourceKey;
    scope: ExamScope;
    masteryStatuses: MasteryStatus[];
    pickRule: ExamPickRule;
    count: number;
    difficulty: ExamFormDifficulty;
    lastResult: ExamFormLastResult;
    practiceDifficulty: ExamFormPracticeDifficulty;
    practiceStatus: ExamFormPracticeStatus;
    balanceByTag: boolean;
}

export const DEFAULT_EXAM_FORM_PREFERENCES: ExamFormPreferences = {
    mode: "generate",
    source: ERROR_ITEMS_EXAM_SOURCE,
    scope: "unmastered",
    masteryStatuses: ["new", "reviewing"],
    pickRule: "least_practiced",
    count: 10,
    difficulty: "medium",
    lastResult: "any",
    practiceDifficulty: "",
    practiceStatus: "all",
    balanceByTag: false,
};

function pick<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
    return typeof value === "string" && (options as readonly string[]).includes(value) ? value as T : fallback;
}

/** 题数限制在 1–50 的整数 */
export function clampExamCount(value: number): number {
    return Math.min(EXAM_FORM_MAX_COUNT, Math.max(1, Math.round(value)));
}

/** 解析本机保存的组卷偏好；字段缺失或不合法时逐项回退默认值 */
export function parseExamFormPreferences(raw: string | null): ExamFormPreferences {
    const defaults = DEFAULT_EXAM_FORM_PREFERENCES;
    if (!raw) return { ...defaults };
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return { ...defaults };
    }
    if (!parsed || typeof parsed !== "object") return { ...defaults };
    const stored = parsed as Record<string, unknown>;
    const parsedScope = pick(EXAM_FORM_SCOPES, stored.scope, defaults.scope);
    const parsedMasteryStatuses = Array.isArray(stored.masteryStatuses)
        ? normalizeMasteryStatuses(
            stored.masteryStatuses.filter(
                (item): item is MasteryStatus => typeof item === "string" && (MASTERY_STATUSES as readonly string[]).includes(item),
            ),
        )
        : resolveMasteryStatuses(parsedScope);
    return {
        mode: pick(EXAM_FORM_MODES, stored.mode, defaults.mode),
        source: pick(EXAM_FORM_SOURCES, stored.source, defaults.source),
        scope: deriveScopeFromMasteryStatuses(parsedMasteryStatuses),
        masteryStatuses: parsedMasteryStatuses,
        pickRule: pick(EXAM_FORM_PICK_RULES, stored.pickRule, defaults.pickRule),
        count: typeof stored.count === "number" && Number.isFinite(stored.count) ? clampExamCount(stored.count) : defaults.count,
        difficulty: pick(EXAM_FORM_DIFFICULTIES, stored.difficulty, defaults.difficulty),
        lastResult: pick(EXAM_FORM_LAST_RESULTS, stored.lastResult, defaults.lastResult),
        practiceDifficulty: stored.practiceDifficulty === ""
            ? ""
            : pick(EXAM_FORM_DIFFICULTIES, stored.practiceDifficulty, "" as ExamFormDifficulty) as ExamFormPracticeDifficulty,
        practiceStatus: pick(EXAM_FORM_PRACTICE_STATUSES, stored.practiceStatus, defaults.practiceStatus),
        balanceByTag: typeof stored.balanceByTag === "boolean" ? stored.balanceByTag : defaults.balanceByTag,
    };
}

export function serializeExamFormPreferences(preferences: ExamFormPreferences): string {
    return JSON.stringify(preferences);
}


export type ExamQuickPresetId = "unmastered_original" | "last_wrong_original" | "weak_variant";

export interface ExamQuickPreset {
    id: ExamQuickPresetId;
    patch: Partial<ExamFormPreferences>;
}

/** 家长常用周末出卷快捷模板：一键填充模式、范围、题量与均衡策略 */
export const EXAM_QUICK_PRESETS: readonly ExamQuickPreset[] = [
    {
        id: "unmastered_original",
        patch: {
            source: ERROR_ITEMS_EXAM_SOURCE,
            mode: "original",
            scope: "unmastered",
            masteryStatuses: ["new", "reviewing"],
            count: 10,
            lastResult: "any",
            balanceByTag: true,
        },
    },
    {
        id: "last_wrong_original",
        patch: {
            source: ERROR_ITEMS_EXAM_SOURCE,
            mode: "original",
            scope: "all",
            masteryStatuses: [],
            count: 10,
            lastResult: "wrong",
            balanceByTag: false,
        },
    },
    {
        id: "weak_variant",
        patch: {
            source: ERROR_ITEMS_EXAM_SOURCE,
            mode: "generate",
            scope: "unmastered",
            masteryStatuses: ["new", "reviewing"],
            count: 10,
            lastResult: "any",
            balanceByTag: true,
        },
    },
] as const;

export function applyExamQuickPreset(
    current: ExamFormPreferences,
    presetId: ExamQuickPresetId,
): ExamFormPreferences {
    const preset = EXAM_QUICK_PRESETS.find((item) => item.id === presetId);
    if (!preset) return current;
    return { ...current, ...preset.patch };
}
