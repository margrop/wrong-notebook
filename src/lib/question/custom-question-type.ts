/**
 * 自定义题型的纯函数定义：显示名、下拉选项与提示词片段。
 * 内置题型仍由 question-type.ts 维护；本模块只处理用户自行添加的题型，
 * 前端下拉、筛选与 AI 提示词共用同一套名称映射，避免各处重复拼装。
 */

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
    /** 该题型的识别与讲解规范，可为空 */
    instructions: string | null;
    isActive: boolean;
}

/** 题型下拉选项：内置题型在前，自定义题型按用户顺序在后 */
export interface QuestionTypeOption {
    value: string;
    label: string;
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
 * 拼装题型下拉选项：内置题型（默认清单）在前，启用的自定义题型在后。
 * builtinNames 为内置题型的中英文显示名映射。
 */
export function buildQuestionTypeOptions(
    customTypes: readonly CustomQuestionTypeInfo[],
    language: "zh" | "en",
    builtinKeys: readonly string[],
    builtinNames: Record<string, string>,
): QuestionTypeOption[] {
    const builtin = builtinKeys.map((key) => ({ value: key, label: builtinNames[key] || key }));
    const custom = activeCustomQuestionTypes(customTypes).map((type) => ({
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
 * 并把自定义题型的讲解说明交给模型。
 */
export function buildQuestionTypeRules(
    baseRules: string,
    customTypes: readonly CustomQuestionTypeInfo[],
    language: "zh" | "en",
): string {
    const active = activeCustomQuestionTypes(customTypes);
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
