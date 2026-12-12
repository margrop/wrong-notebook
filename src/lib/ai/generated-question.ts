import type { ParsedQuestion } from './types';
import { normalizeQuestionType } from '@/lib/question/question-type';

const CIRCLED_NUMBERS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'] as const;

// 小问编号：全角（1）任意位置，半角 (1) 只认行首或句读之后，避免把 f(1) 当作小问
const PART_MARK_FULL = /（\s*(\d{1,2})\s*）/g;
const PART_MARK_HALF = /(^|[\n。；;：:？?！!]\s*)\(\s*(\d{1,2})\s*\)/g;

/** 收集题干中的小问编号；同一编号重复出现只计一次 */
function collectPartNumbers(text: string): number[] {
    const numbers = new Set<number>();
    for (const match of text.matchAll(PART_MARK_FULL)) numbers.add(Number(match[1]));
    for (const match of text.matchAll(PART_MARK_HALF)) numbers.add(Number(match[2]));
    return Array.from(numbers);
}

/** 把括号编号换成圈码；编号超出 ①～⑩ 时保留原文 */
function replacePartMarks(text: string): string {
    return text
        .replace(PART_MARK_FULL, (match, number: string) => CIRCLED_NUMBERS[Number(number) - 1] ?? match)
        .replace(PART_MARK_HALF, (match, prefix: string, number: string) => `${prefix}${CIRCLED_NUMBERS[Number(number) - 1] ?? `(${number})`}`);
}

/**
 * 多小问题目统一在每问前加 ①②③… 序号，单小问保持原文。
 * 答案和解析使用同一套序号，保证与小问一一对应。
 */
export function numberSubQuestions(questionText: string, answerText: string, analysis: string): Pick<ParsedQuestion, 'questionText' | 'answerText' | 'analysis'> {
    const numbers = collectPartNumbers(questionText);
    const alreadyCircled = /[①②③④⑤⑥⑦⑧⑨⑩]/u.test(questionText);
    // 单小问、已带圈码或编号超出 ①～⑩ 时不改写，避免重复编号或出现不一致的序号
    if (numbers.length < 2 || alreadyCircled || numbers.some((number) => number < 1 || number > CIRCLED_NUMBERS.length)) {
        return { questionText, answerText, analysis };
    }
    return {
        questionText: replacePartMarks(questionText),
        answerText: replacePartMarks(answerText),
        analysis: replacePartMarks(analysis),
    };
}

/** 只清理生成题目的排版标记，原题识别保持原文。 */
export function normalizeGeneratedQuestion(question: ParsedQuestion, questionType?: string | null): ParsedQuestion {
    const questionText = question.questionText
        .replace(/[（(【\[]\s*(?:(?:本题|共|满分)\s*)?\d+(?:\.\d+)?\s*(?:分|points?|marks?|pts?\.?)\s*[）)】\]]/giu, '')
        .replace(/^\s*(?:#{1,6}\s*)?(?:第\s*\d+\s*题\s*[:：.、]?|(?:Question|Problem)\s*\d+\s*[:：.、]?|\d+\s*(?:[、．]|\.(?!\d)))\s*/iu, '')
        .trim();

    // 不能靠删除选项把选择题变成填空题；不合规输出交给现有的生成失败/重试流程处理。
    const hasOptionLine = /^\s*(?:[-*]\s*)?(?:[A-DＡ-Ｄ][.．、:：)）]|[（(][A-DＡ-Ｄ][）)])\s*\S/imu.test(questionText);
    const inlineOptions = questionText.match(/(?:^|\s)(?:[A-DＡ-Ｄ][.．、:：)）]|[（(][A-DＡ-Ｄ][）)])/giu) || [];

    // 圈码检测：区分"候选选项"和"条件编号"
    // 多个信号综合判断，避免单一信号失效导致误判
    const hasChoiceLeadIn = /(?:下列|以下|选择|答案|哪项|哪一|正确的是|正确的是)/u.test(questionText);
    const circledItems = questionText.match(/[①②③④⑤⑥⑦⑧⑨⑩][^①②③④⑤⑥⑦⑧⑨⑩]*/gu) || [];

    const isChoiceWithCircled = (() => {
        if (circledItems.length < 2) return false;
        // 有引导词时：≥2 个圈码即可判为选项（引导词是强信号）
        if (hasChoiceLeadIn) return true;
        // 无引导词时：要求 ≥4 个圈码（对应 ABCD 四项），避免把条件编号误判为选项；
        // 但四个小问也常用圈码，句子带句读或作答要求动词时按小问处理
        if (circledItems.length >= 4) {
            const partLike = circledItems.filter((item) =>
                /[。；;]|求|证明|计算|说明|化简|解|画|写出|比较|讨论|判断/u.test(item.slice(1))
            ).length;
            return partLike < 3;
        }
        return false;
    })();

    const type = normalizeQuestionType(questionType);
    const isChoiceType = type === 'single_choice' || type === 'multiple_choice';
    const hasOptions = hasOptionLine || inlineOptions.length >= 2 || isChoiceWithCircled;

    if (!questionText) {
        throw new Error('AI_RESPONSE_ERROR: 生成题目必须为不含选项的填空题或解答题');
    }
    if (isChoiceType && !hasOptions) {
        throw new Error('AI_RESPONSE_ERROR: 选择题必须包含至少两个 A/B/C/D 选项');
    }
    if (!isChoiceType && hasOptions) {
        throw new Error('AI_RESPONSE_ERROR: 生成题目必须为不含选项的填空题或解答题');
    }

    return {
        ...question,
        ...numberSubQuestions(questionText, question.answerText, question.analysis),
    };
}
