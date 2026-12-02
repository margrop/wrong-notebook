import { describe, expect, it } from 'vitest';
import {
    buildQuestionTypeOptions,
    buildQuestionTypeRules,
    customQuestionTypeName,
    questionTypeDisplayName,
} from '@/lib/question/custom-question-type';
import type { CustomQuestionTypeInfo } from '@/lib/question/custom-question-type';
import { QUESTION_TYPES, QUESTION_TYPE_NAMES_EN, QUESTION_TYPE_NAMES_ZH, normalizeQuestionType } from '@/lib/question/question-type';
import { groupExamQuestions } from '@/lib/exam/exam-sections';

const custom: CustomQuestionTypeInfo[] = [
    { id: 'type-1', key: 'custom_1', nameZh: '七选五', nameEn: 'Seven Choose Five', instructions: '从 A~G 中选五个填入 1~5。', isActive: true },
    { id: 'type-2', key: 'custom_2', nameZh: '看图说话', nameEn: null, instructions: null, isActive: false },
];

describe('自定义题型 key', () => {
    it('接受 custom_ 数字 key，拒绝非法或内置别名', () => {
        expect(normalizeQuestionType('custom_1')).toBe('custom_1');
        expect(normalizeQuestionType('CUSTOM_12')).toBe('custom_12');
        expect(normalizeQuestionType('custom_')).toBeNull();
        expect(normalizeQuestionType('custom_abc')).toBeNull();
        expect(normalizeQuestionType('custom-1')).toBeNull();
    });

    it('内置题型仍按别名规范化', () => {
        expect(normalizeQuestionType('单选题')).toBe('single_choice');
    });
});

describe('自定义题型显示', () => {
    it('按语言取名称，英文名缺失时沿用中文名', () => {
        expect(customQuestionTypeName(custom[0], 'zh')).toBe('七选五');
        expect(customQuestionTypeName(custom[0], 'en')).toBe('Seven Choose Five');
        expect(customQuestionTypeName(custom[1], 'en')).toBe('看图说话');
    });

    it('下拉只包含启用的自定义题型，内置题型在前', () => {
        const options = buildQuestionTypeOptions(custom, 'zh', QUESTION_TYPES, QUESTION_TYPE_NAMES_ZH);
        expect(options.slice(0, QUESTION_TYPES.length).map((option) => option.value)).toEqual([...QUESTION_TYPES]);
        expect(options).toContainEqual({ value: 'custom_1', label: '七选五' });
        expect(options.map((option) => option.value)).not.toContain('custom_2');
    });

    it('显示名优先内置文案，其次用户名称，找不到时回退 key', () => {
        expect(questionTypeDisplayName('single_choice', custom, 'zh', QUESTION_TYPE_NAMES_ZH)).toBe('单选题');
        expect(questionTypeDisplayName('custom_1', custom, 'en', QUESTION_TYPE_NAMES_EN)).toBe('Seven Choose Five');
        expect(questionTypeDisplayName('custom_9', custom, 'zh', QUESTION_TYPE_NAMES_ZH)).toBe('custom_9');
        expect(questionTypeDisplayName(null, custom, 'zh', QUESTION_TYPE_NAMES_ZH)).toBe('');
    });
});

describe('自定义题型提示词', () => {
    it('追加启用题型的 key、名称与说明，停用题型不进入提示词', () => {
        const rules = buildQuestionTypeRules('基础规则', custom, 'zh');
        expect(rules).toContain('基础规则');
        expect(rules).toContain('custom_1（七选五）：从 A~G 中选五个填入 1~5。');
        expect(rules).not.toContain('custom_2');
    });

    it('没有自定义题型时返回基础规则原文', () => {
        expect(buildQuestionTypeRules('基础规则', [], 'zh')).toBe('基础规则');
    });
});

describe('试卷按自定义题型分大题', () => {
    it('自定义题型单独成组，标题使用用户名称，停用题型保留原 key', () => {
        const questions = [
            { id: 'q1', order: 1, questionType: 'custom_1' },
            { id: 'q2', order: 2, questionType: 'custom_2' },
            { id: 'q3', order: 3, questionType: 'single_choice' },
        ];
        const sections = groupExamQuestions(questions, 'zh', custom);
        expect(sections.map((section) => section.title)).toEqual([
            '一、单选题',
            '二、七选五',
            '三、custom_2',
        ]);
        expect(sections.map((section) => section.items.map((item) => item.question.id))).toEqual([
            ['q3'],
            ['q1'],
            ['q2'],
        ]);
        expect(sections.map((section) => section.items[0].displayNumber)).toEqual([1, 2, 3]);
    });
});
