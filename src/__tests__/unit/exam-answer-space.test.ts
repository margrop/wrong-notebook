import { describe, it, expect } from 'vitest';
import {
    AUTO_ANSWER_SPACE_PX,
    COMPACT_AUTO_ANSWER_SPACE_MAX_PX,
    FILL_ANSWER_SPACE_MAX_PX,
    FILL_ANSWER_SPACE_WIDTH_RATIO,
    FIXED_ANSWER_SPACE_PX,
    MAX_CUSTOM_ANSWER_SPACE_PX,
    MIN_CUSTOM_ANSWER_SPACE_PX,
    SOLUTION_EXTRA_PER_PART_PX,
    SOLUTION_MAX_PX,
    clampAnswerSpacePx,
    normalizeCustomAnswerSpacePx,
    countQuestionParts,
    detectQuestionKind,
    estimateTextWidthPx,
    getAnswerSpacePx,
    isAnswerSpaceMode,
    resolveQuestionAnswerSpacePx,
} from '@/lib/exam/exam-answer-space';

describe('detectQuestionKind', () => {
    it('识别逐行或同行排列的选项为选择题', () => {
        expect(detectQuestionKind('下列哪个数是质数？\nA. 4\nB. 6\nC. 7\nD. 9')).toBe('choice');
        expect(detectQuestionKind('计算 $2+3$ 的值（ ）  A．4  B．5  C．6  D．7')).toBe('choice');
        expect(detectQuestionKind('下列正确的是（ ） A. x=1 B. x=2 C. x=3 D. x=4')).toBe('choice');
        expect(detectQuestionKind('Which is prime? (A) 4 (B) 6 (C) 7 (D) 9')).toBe('choice');
    });

    it('不把点名或地名当作选项', () => {
        expect(detectQuestionKind('已知 A、B、C 三点共线，求证：AB+BC=AC。')).toBe('solution');
        expect(detectQuestionKind('甲从 A 地出发前往 B 地，C 地在两地之间，求两人相遇时间。')).toBe('solution');
    });

    it('识别判断题', () => {
        expect(detectQuestionKind('判断下列说法是否正确：0 是自然数。')).toBe('judgment');
        expect(detectQuestionKind('True or False: every square is a rectangle.')).toBe('judgment');
    });

    it('识别下划线、空括号等填空标记，而多小问或证明解答题仍按大题处理', () => {
        expect(detectQuestionKind('$3 \\times 4 =$ ______。')).toBe('fill');
        expect(detectQuestionKind('一个三角形的内角和是（ ）度。')).toBe('fill');
        expect(detectQuestionKind('2 + 3 = ()')).toBe('fill');
        expect(detectQuestionKind('圆的周长公式是 \\_\\_\\_。')).toBe('fill');
        expect(detectQuestionKind('$x = \\underline{\\quad}$')).toBe('fill');
        expect(detectQuestionKind('已知函数。（1）当 x=1 时，y=____；（2）求函数的最小值。')).toBe('solution');
        expect(detectQuestionKind('如图，已知 AB=____，求证：△ABC ≌ △DEF。')).toBe('solution');
    });

    it('识别圈号选择题（①②③）与多小问纯填空题，避免误判为大题留出大片空白', () => {
        expect(detectQuestionKind('用算式26-12解决的问题是（ ）。\n①凡凡有多少朵小红花\n②乐乐有多少朵小红花\n③阳阳比凡凡多多少朵小红花')).toBe('choice');
        expect(detectQuestionKind('（1）▲+▲+▲=15，▲=（ ）；（2）★+★=20，★=（___）')).toBe('fill');
    });

    it('乘号和函数括号不影响判断，其余按解答题处理', () => {
        expect(detectQuestionKind('计算 $12 × 5$，并写出过程。')).toBe('solution');
        expect(detectQuestionKind('已知 $f(x)=x^2$，求 $f(3)$。')).toBe('solution');
    });
});

describe('countQuestionParts', () => {
    it('统计全角与行首半角小问编号', () => {
        expect(countQuestionParts('已知函数。（1）求最小值；（2）求单调区间；（3）证明不等式。')).toBe(3);
        expect(countQuestionParts('已知数列。\n(1) 求通项；\n(2) 求前 n 项和。')).toBe(2);
    });

    it('不把函数参数当作小问，没有小问时为 1', () => {
        expect(countQuestionParts('已知 f(1)=2，f(2)=5，求 f(3)。')).toBe(1);
    });
});

describe('getAnswerSpacePx', () => {
    it('固定模式所有题目使用同一高度', () => {
        expect(getAnswerSpacePx('none', 'A. 1\nB. 2\nC. 3')).toBe(0);
        expect(getAnswerSpacePx('small', '求解。')).toBe(FIXED_ANSWER_SPACE_PX.small);
        expect(getAnswerSpacePx('medium', '______')).toBe(120);
        expect(getAnswerSpacePx('large', '求解。')).toBe(FIXED_ANSWER_SPACE_PX.large);
    });

    it('自动模式按题型取高度，解答题随小问增加并有上限', () => {
        expect(getAnswerSpacePx('auto', '结果是 ______。')).toBe(AUTO_ANSWER_SPACE_PX.fill);
        expect(getAnswerSpacePx('auto', '求解方程 $x^2=4$。')).toBe(AUTO_ANSWER_SPACE_PX.solution);
        expect(getAnswerSpacePx('auto', '（1）求 a；（2）求 b。'))
            .toBe(AUTO_ANSWER_SPACE_PX.solution + SOLUTION_EXTRA_PER_PART_PX);
        expect(getAnswerSpacePx('auto', '（1）（2）（3）（4）（5）（6）（7）')).toBe(SOLUTION_MAX_PX);
        expect(AUTO_ANSWER_SPACE_PX.fill).toBeLessThan(AUTO_ANSWER_SPACE_PX.solution);
    });

    it('填空题按答案文字宽度扩展留白，至少为宽度的 1.3 倍', () => {
        // 「北京」两个全角字约 32px，1.3 倍向上取整为 42px
        expect(getAnswerSpacePx('auto', '中国的首都是 ______。', '北京')).toBe(42);
        // 「x=4」三个半角字符约 24px，1.3 倍向上取整为 32px
        expect(getAnswerSpacePx('auto', '1 + 1 = ____', 'x=4')).toBe(32);
        // 空答案或纯空白答案保持下限
        expect(getAnswerSpacePx('auto', '1 + 1 = ____', '')).toBe(AUTO_ANSWER_SPACE_PX.fill);
        expect(getAnswerSpacePx('auto', '1 + 1 = ____', '   ')).toBe(AUTO_ANSWER_SPACE_PX.fill);
        expect(getAnswerSpacePx('auto', '1 + 1 = ____', null)).toBe(AUTO_ANSWER_SPACE_PX.fill);
    });

    it('填空题长答案留白按比例计算但不超过上限，避免版面溢出', () => {
        const longAnswer = '长'.repeat(100);
        const width = estimateTextWidthPx(longAnswer);
        expect(width).toBeGreaterThan(FILL_ANSWER_SPACE_MAX_PX / FILL_ANSWER_SPACE_WIDTH_RATIO);
        expect(getAnswerSpacePx('auto', '填空 ______。', longAnswer)).toBe(FILL_ANSWER_SPACE_MAX_PX);
    });

    it('固定留白档位不受答案宽度影响，非填空题也不按答案扩展', () => {
        expect(getAnswerSpacePx('small', '填空 ______。', '长'.repeat(100))).toBe(FIXED_ANSWER_SPACE_PX.small);
        expect(getAnswerSpacePx('auto', '求解方程 $x^2=4$。', 'x=4')).toBe(AUTO_ANSWER_SPACE_PX.solution);
        expect(getAnswerSpacePx('auto', '（1）求 a；（2）求 b。', 'a=1，b=2'))
            .toBe(AUTO_ANSWER_SPACE_PX.solution + SOLUTION_EXTRA_PER_PART_PX);
    });
});

describe('isAnswerSpaceMode', () => {
    it('只接受已定义的模式', () => {
        expect(isAnswerSpaceMode('auto')).toBe(true);
        expect(isAnswerSpaceMode('large')).toBe(true);
        expect(isAnswerSpaceMode('huge')).toBe(false);
        expect(isAnswerSpaceMode(null)).toBe(false);
    });
});

describe('clampAnswerSpacePx & resolveQuestionAnswerSpacePx', () => {
    it('限制单题自定义留白高度在有效区间并四舍五入', () => {
        expect(clampAnswerSpacePx(-20)).toBe(MIN_CUSTOM_ANSWER_SPACE_PX);
        expect(clampAnswerSpacePx(999)).toBe(MAX_CUSTOM_ANSWER_SPACE_PX);
        expect(clampAnswerSpacePx(135.6)).toBe(136);
        expect(clampAnswerSpacePx(Number.NaN)).toBe(MIN_CUSTOM_ANSWER_SPACE_PX);
    });

    it('单题自定义留白优先于全局模式，未设置时回退到全局模式', () => {
        expect(resolveQuestionAnswerSpacePx('auto', '1 + 1 = ____', 200, '北京')).toBe(200);
        expect(resolveQuestionAnswerSpacePx('large', '求解。', 0, '北京')).toBe(0);
        expect(resolveQuestionAnswerSpacePx('auto', '1 + 1 = ____', null)).toBe(AUTO_ANSWER_SPACE_PX.fill);
        expect(resolveQuestionAnswerSpacePx('auto', '中国的首都是 ______。', null, '北京')).toBe(42);
        expect(resolveQuestionAnswerSpacePx('small', '求解。', undefined)).toBe(FIXED_ANSWER_SPACE_PX.small);
    });

    it('优先采用已知的标准题型，并在紧凑模式下限制自动留白上限', () => {
        expect(getAnswerSpacePx('auto', '一段无明显选项标记的题干', 'A', 'single_choice')).toBe(AUTO_ANSWER_SPACE_PX.choice);
        expect(getAnswerSpacePx('auto', '一段无明显标记的题干', '对', 'true_false')).toBe(AUTO_ANSWER_SPACE_PX.judgment);
        expect(resolveQuestionAnswerSpacePx('auto', '（1）求 a；（2）求 b。', null, null, 'solution', true))
            .toBe(COMPACT_AUTO_ANSWER_SPACE_MAX_PX);
        // 单题手动留白不受紧凑模式上限影响
        expect(resolveQuestionAnswerSpacePx('auto', '求解。', 260, null, 'solution', true)).toBe(260);
    });
});

describe('normalizeCustomAnswerSpacePx', () => {
    it('0～600 的整数原样保留', () => {
        expect(normalizeCustomAnswerSpacePx(0)).toBe(0);
        expect(normalizeCustomAnswerSpacePx(240)).toBe(240);
        expect(normalizeCustomAnswerSpacePx(600)).toBe(600);
    });

    it.each([undefined, null, -1, 601, 50.5, Number.NaN, '120'])('缺省或非法值 %s 视为未设置', (value) => {
        expect(normalizeCustomAnswerSpacePx(value)).toBeNull();
    });
});
