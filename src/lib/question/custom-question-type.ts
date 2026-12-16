/**
 * 自定义题型的纯函数定义：显示名、学科过滤、下拉选项与提示词片段。
 * 内置题型仍由 question-type.ts 维护；本模块只处理用户自行添加的题型，
 * 前端下拉、筛选与 AI 提示词共用同一套名称映射与学科匹配规则，避免各处重复拼装。
 */

import { isNotebookSubject, type NotebookSubject } from "@/lib/notebook-scope";
import { inferSubjectFromName } from "@/lib/tags/knowledge-tags";

/** 用户自定义题型的稳定 key 前缀 */
export const CUSTOM_QUESTION_TYPE_KEY_PREFIX = "custom_";

/** 自定义题型 key：custom_ 加数字，由服务端按用户分配，创建后不变 */
export const CUSTOM_QUESTION_TYPE_KEY_PATTERN = /^custom_[0-9]{1,6}$/;

/** 判断是否为合法的自定义题型 key */
export function isCustomQuestionTypeKey(value: string): boolean {
    return CUSTOM_QUESTION_TYPE_KEY_PATTERN.test(value);
}

/** 自定义题型记录（只保留前端与提示词需要的字段） */
export interface CustomQuestionTypeInfo {
    /** 记录 id，前端按 id 修改/删除；提示词只用 key 与名称 */
    id: string;
    key: string;
    nameZh: string;
    nameEn: string | null;
    /** 适用学科 key（如 english / math）；为 null 或未设置时表示通用题型，所有科目均显示 */
    subjectKey?: string | null;
    /** 该题型的识别与讲解规范，可为空 */
    instructions: string | null;
    isActive: boolean;
}

/** 题型下拉选项：内置题型在前，自定义题型按用户顺序在后 */
export interface QuestionTypeOption {
    value: string;
    label: string;
}

/** 题型选项的学科过滤参数 */
export interface QuestionTypeSubjectFilter {
    /** 单个学科 key（如 english）或错题本名称（如「高一英语」） */
    subject?: string | null;
    /** 多个学科 key 或错题本名称（如组卷时选中多个错题本） */
    subjects?: readonly (string | null | undefined)[];
    /** 当前已选中的题型 key，即使不属于当前学科也保留显示，避免回显丢失 */
    selected?: readonly string[];
}

/** 将学科 key 或错题本名称规范化为标准学科 key；无法识别时返回 null */
export function resolveCustomTypeSubjectKey(subject?: string | null): NotebookSubject | null {
    const trimmed = subject?.trim();
    if (!trimmed) return null;
    if (isNotebookSubject(trimmed)) return trimmed;
    const inferred = inferSubjectFromName(trimmed);
    return inferred && isNotebookSubject(inferred) ? inferred : null;
}

/** 按语言取自定义题型显示名：英文名缺失时沿用中文名，保证界面始终可读 */
export function customQuestionTypeName(type: CustomQuestionTypeInfo, language: "zh" | "en"): string {
    return language === "en" && type.nameEn?.trim() ? type.nameEn.trim() : type.nameZh;
}

/** 自定义题型按是否启用过滤，停用的题型不出现在新增下拉里 */
export function activeCustomQuestionTypes(types: readonly CustomQuestionTypeInfo[]): CustomQuestionTypeInfo[] {
    return types.filter((type) => type.isActive);
}

/**
 * 按学科过滤启用的自定义题型：
 * - subjectKey 为空（通用题型）在所有科目中都显示；
 * - 指定了学科时，只显示通用题型 + 匹配该学科的自定义题型（以及当前已选中的题型）；
 * - 无法识别具体学科时，展示全部启用的自定义题型。
 */
export function filterCustomQuestionTypesForSubject(
    types: readonly CustomQuestionTypeInfo[],
    filter?: QuestionTypeSubjectFilter,
): CustomQuestionTypeInfo[] {
    const active = activeCustomQuestionTypes(types);
    if (!filter) return active;

    const selectedSet = new Set(filter.selected ?? []);
    const targetSubjects = new Set<NotebookSubject>();

    if (filter.subjects !== undefined) {
        if (filter.subjects.length === 0) return active;
        for (const item of filter.subjects) {
            const resolved = resolveCustomTypeSubjectKey(item);
            // 只要选中了无法归类到标准学科的错题本，就保留全部启用题型避免误隐藏
            if (!resolved) return active;
            targetSubjects.add(resolved);
        }
    } else if (filter.subject !== undefined) {
        const resolved = resolveCustomTypeSubjectKey(filter.subject);
        if (!resolved) return active;
        targetSubjects.add(resolved);
    } else {
        return active;
    }

    return active.filter((type) => {
        if (selectedSet.has(type.key)) return true;
        const typeSubject = resolveCustomTypeSubjectKey(type.subjectKey);
        return typeSubject === null || targetSubjects.has(typeSubject);
    });
}

/**
 * 拼装题型下拉选项：内置题型（默认清单）在前，启用的自定义题型在后。
 * builtinNames 为内置题型的中英文显示名映射；传入 subjectFilter 时按「通用 + 匹配学科」过滤自定义题型。
 */
export function buildQuestionTypeOptions(
    customTypes: readonly CustomQuestionTypeInfo[],
    language: "zh" | "en",
    builtinKeys: readonly string[],
    builtinNames: Record<string, string>,
    subjectFilter?: QuestionTypeSubjectFilter,
): QuestionTypeOption[] {
    const builtin = builtinKeys.map((key) => ({ value: key, label: builtinNames[key] || key }));
    const custom = filterCustomQuestionTypesForSubject(customTypes, subjectFilter).map((type) => ({
        value: type.key,
        label: customQuestionTypeName(type, language),
    }));
    return [...builtin, ...custom];
}

/**
 * 取题型显示名：内置题型用界面文案，自定义题型用用户配置的名称；
 * 找不到配置（如题型已删除）时回退显示原始 key，避免把题目显示成「其他」。
 */
export function questionTypeDisplayName(
    key: string | null | undefined,
    customTypes: readonly CustomQuestionTypeInfo[],
    language: "zh" | "en",
    builtinNames: Record<string, string>,
): string {
    if (!key) return "";
    if (builtinNames[key]) return builtinNames[key];
    const custom = customTypes.find((type) => type.key === key);
    return custom ? customQuestionTypeName(custom, language) : key;
}

/**
 * 在基础题型规则后追加用户自定义题型清单。
 * 识别、重解与重标注提示词都使用本函数，确保模型只输出用户实际配置的 key，
 * 并把自定义题型的讲解说明交给模型。传入 subject 时仅包含通用题型与该学科题型。
 */
export function buildQuestionTypeRules(
    baseRules: string,
    customTypes: readonly CustomQuestionTypeInfo[],
    language: "zh" | "en",
    subject?: string | null,
): string {
    const active = filterCustomQuestionTypesForSubject(
        customTypes,
        subject !== undefined ? { subject } : undefined,
    );
    if (active.length === 0) return baseRules;
    const lines = active.map((type) => {
        const name = customQuestionTypeName(type, language);
        const instructions = type.instructions?.trim();
        return instructions
            ? `- ${type.key}（${name}）：${instructions}`
            : `- ${type.key}（${name}）`;
    });
    const heading = language === "zh"
        ? "用户还自定义了以下题型；当题目符合该题型的名称或说明时，key 必须原样填写上面的自定义 key："
        : "The user also defined the following custom question types; when a question matches the name or description, output that custom key verbatim:";
    return `${baseRules}\n${heading}\n${lines.join("\n")}`;
}
