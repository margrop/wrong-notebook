/** 年级学期统一用中文保存，界面按当前语言显示。 */
export const GRADE_NAMES = ['一年级', '二年级', '三年级', '四年级', '五年级', '六年级', '初一', '初二', '初三', '高一', '高二', '高三', '大一', '大二', '大三', '大四'] as const;

export const GRADE_SEMESTERS = GRADE_NAMES.flatMap((grade) => [`${grade}上`, `${grade}下`]);

/** 各教育阶段对应的年级名列表（索引区间，与 GRADE_NAMES 对齐） */
export const STAGE_GRADE_RANGES: Record<string, { start: number; end: number }> = {
    primary: { start: 0, end: 6 },
    junior_high: { start: 6, end: 9 },
    senior_high: { start: 9, end: 12 },
    university: { start: 12, end: 16 },
};

/** 某学段下的全部年级名 */
export function gradesForStage(educationStage: string): string[] {
    const range = STAGE_GRADE_RANGES[educationStage];
    if (!range) return [];
    return GRADE_NAMES.slice(range.start, range.end);
}

/** 从年级学期值（如「四年级上」「初一下」）解析出年级名和学期 */
export function parseGradeSemester(value: string): { grade: string; semester: '上' | '下' } | null {
    if (value.endsWith('上')) return { grade: value.slice(0, -1), semester: '上' };
    if (value.endsWith('下')) return { grade: value.slice(0, -1), semester: '下' };
    return null;
}

/** K12 题库可用年级编号（1=一年级 … 12=高三） */
export const K12_GRADE_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

/** 某学段对应的 K12 年级编号列表（university 无 K12 题库年级，返回空数组） */
export function gradeNumbersForStage(educationStage: string): number[] {
    const range = STAGE_GRADE_RANGES[educationStage];
    if (!range || range.start >= 12) return [];
    const end = Math.min(range.end, 12);
    const numbers: number[] = [];
    for (let i = range.start; i < end; i += 1) {
        numbers.push(i + 1);
    }
    return numbers;
}

/** 将 K12 年级编号（1–12）转为界面文案 */
export function gradeNumberLabel(grade: number, language: 'zh' | 'en' = 'zh'): string {
    if (!Number.isInteger(grade) || grade < 1 || grade > 12) return String(grade);
    return language === 'en' ? `Grade ${grade}` : GRADE_NAMES[grade - 1];
}

/** 从年级学期文本（如「初一上」「四年级下」）解析 K12 年级编号（1–12）；无法匹配返回 null */
export function gradeNumberFromText(gradeSemester: string | null | undefined): number | null {
    if (!gradeSemester) return null;
    const index = GRADE_NAMES.findIndex((name) => gradeSemester.startsWith(name));
    return index >= 0 && index < 12 ? index + 1 : null;
}
