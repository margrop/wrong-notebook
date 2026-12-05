import { normalizeQuestionType } from '@/lib/question/question-type';
import { normalizeSubject } from '../schema';
import { GENERIC_TEACHING_RULE_ID, TEACHING_RULES } from './manifest';
import type { TeachingRuleContext, TeachingRuleOverrides, TeachingRuleResolution } from './types';

/**
 * 按受控的科目和题型选择讲解规则。无法精确匹配时返回通用兜底，保证旧题和新题都能继续解答。
 * 管理员覆盖优先于源码默认文本；覆盖为空时回退默认，避免一次误清空导致规则失效。
 */
export function resolveTeachingRule(
    context: TeachingRuleContext,
    language: 'zh' | 'en' = 'zh',
    overrides?: TeachingRuleOverrides,
): TeachingRuleResolution {
    const subject = normalizeSubject(context.subject) ?? null;
    const questionType = normalizeQuestionType(context.questionType);

    // 自定义题型：按用户配置的说明讲解，说明为空时仍走通用兜底
    const customType = questionType
        ? context.customQuestionTypes?.find((type) => type.key === questionType && type.isActive)
        : undefined;
    if (customType?.instructions?.trim()) {
        return {
            ruleId: `custom.${customType.key}.v1`,
            matched: true,
            confidence: 'high',
            subject,
            questionType,
            instructions: customType.instructions.trim(),
        };
    }

    const matched = TEACHING_RULES.find((rule) => rule.subject === subject && rule.questionType === questionType);

    if (!matched) {
        return {
            ruleId: GENERIC_TEACHING_RULE_ID,
            matched: false,
            confidence: 'fallback',
            subject,
            questionType,
            instructions: '',
        };
    }

    const override = overrides?.[matched.id]?.[language]?.trim();
    return {
        ruleId: matched.id,
        matched: true,
        confidence: 'high',
        subject,
        questionType,
        instructions: override || matched.instructions[language],
    };
}
