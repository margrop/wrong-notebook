import type { QuestionType } from '@/lib/question/question-type';
import type { CustomQuestionTypeInfo } from '@/lib/question/custom-question-type';

export interface TeachingRuleContext {
    subject?: string | null;
    questionType?: string | null;
    knowledgePoints?: readonly string[];
    gradeSemester?: string | null;
    /** 用户自定义题型：匹配当前题型时使用其说明 */
    customQuestionTypes?: readonly CustomQuestionTypeInfo[];
}

export interface TeachingRuleDefinition {
    id: string;
    subject: string;
    questionType: QuestionType;
    instructions: {
        zh: string;
        en: string;
    };
}

/** 管理员覆盖的讲解规则文本：按语言分别保存，留空使用源码默认规则 */
export type TeachingRuleOverrides = Record<string, { zh?: string; en?: string }>;

export interface TeachingRuleResolution {
    ruleId: string;
    matched: boolean;
    confidence: 'high' | 'fallback';
    subject: string | null;
    questionType: string | null;
    instructions: string;
}
