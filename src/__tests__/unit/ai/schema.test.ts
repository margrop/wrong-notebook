/**
 * AI Schema 单元测试
 *
 * 测试 Zod 验证 schema，特别是新增的错因分析字段
 */
import { describe, it, expect } from 'vitest';
import { ParsedQuestionSchema, safeParseParsedQuestion, parseMasteryEvaluation, parseExamAnswerGrading, normalizeSubject, parseTagSuggestion, parseDifficultyStars, parseQuestionType } from '@/lib/ai/schema';
import { extractJsonObject, stripThinkingTags } from '@/lib/ai/json';

describe('ParsedQuestionSchema 验证', () => {
    const validBaseQuestion = {
        questionText: '求解方程 2x + 3 = 7',
        answerText: 'x = 2',
        analysis: '移项后计算得出 x = 2',
        subject: '数学',
        knowledgePoints: ['一元一次方程'],
        requiresImage: false,
    };

    describe('基础字段验证', () => {
        it('应该接受有效的基础题目数据', () => {
            const result = ParsedQuestionSchema.safeParse(validBaseQuestion);
            expect(result.success).toBe(true);
        });

        it('questionText 不能为空', () => {
            const result = ParsedQuestionSchema.safeParse({
                ...validBaseQuestion,
                questionText: '',
            });
            expect(result.success).toBe(false);
        });

        it('answerText 不能为空', () => {
            const result = ParsedQuestionSchema.safeParse({
                ...validBaseQuestion,
                answerText: '',
            });
            expect(result.success).toBe(false);
        });

        it('analysis 不能为空', () => {
            const result = ParsedQuestionSchema.safeParse({
                ...validBaseQuestion,
                analysis: '',
            });
            expect(result.success).toBe(false);
        });
    });

    describe('错因分析字段验证', () => {
        it('应该接受包含完整错因分析的数据', () => {
            const result = ParsedQuestionSchema.safeParse({
                ...validBaseQuestion,
                wrongAnswerText: 'x = 4',
                mistakeAnalysis: '计算错误',
                mistakeStatus: 'wrong_attempt',
            });
            expect(result.success).toBe(true);
            if (result.success) {
                expect(result.data.wrongAnswerText).toBe('x = 4');
                expect(result.data.mistakeAnalysis).toBe('计算错误');
                expect(result.data.mistakeStatus).toBe('wrong_attempt');
            }
        });

        it('错因字段缺失时应该使用默认值', () => {
            const result = ParsedQuestionSchema.safeParse(validBaseQuestion);
            expect(result.success).toBe(true);
            if (result.success) {
                expect(result.data.wrongAnswerText).toBe('');
                expect(result.data.mistakeAnalysis).toBe('');
                expect(result.data.mistakeStatus).toBe('unknown');
            }
        });

        it('mistakeStatus 只接受合法值', () => {
            const validStatuses = ['not_attempted', 'wrong_attempt', 'unknown'];

            validStatuses.forEach(status => {
                const result = ParsedQuestionSchema.safeParse({
                    ...validBaseQuestion,
                    mistakeStatus: status,
                });
                expect(result.success).toBe(true);
            });
        });

        it('mistakeStatus 拒绝非法值', () => {
            const result = ParsedQuestionSchema.safeParse({
                ...validBaseQuestion,
                mistakeStatus: 'invalid_status',
            });
            expect(result.success).toBe(false);
        });

        it('wrongAnswerText 可以为空字符串', () => {
            const result = ParsedQuestionSchema.safeParse({
                ...validBaseQuestion,
                wrongAnswerText: '',
            });
            expect(result.success).toBe(true);
            if (result.success) {
                expect(result.data.wrongAnswerText).toBe('');
            }
        });

        it('mistakeAnalysis 可以为空字符串', () => {
            const result = ParsedQuestionSchema.safeParse({
                ...validBaseQuestion,
                mistakeAnalysis: '',
            });
            expect(result.success).toBe(true);
            if (result.success) {
                expect(result.data.mistakeAnalysis).toBe('');
            }
        });
    });

    describe('safeParseParsedQuestion', () => {
        it('应该安全解析有效数据', () => {
            const result = safeParseParsedQuestion(validBaseQuestion);
            expect(result.success).toBe(true);
            if (result.success) {
                expect(result.data.questionText).toBe(validBaseQuestion.questionText);
            }
        });

        it('应该安全解析包含错因的数据', () => {
            const dataWithMistake = {
                ...validBaseQuestion,
                wrongAnswerText: 'x = 4',
                mistakeStatus: 'wrong_attempt',
            };
            const result = safeParseParsedQuestion(dataWithMistake);
            expect(result.success).toBe(true);
            if (result.success) {
                expect(result.data.wrongAnswerText).toBe('x = 4');
                expect(result.data.mistakeStatus).toBe('wrong_attempt');
            }
        });

        it('无效数据应该返回失败结果', () => {
            const result = safeParseParsedQuestion({
                ...validBaseQuestion,
                questionText: '',
            });
            expect(result.success).toBe(false);
        });
    });
});

describe('JSON 提取的 LaTeX 与代码块容错', () => {
    it('修复单反斜杠 LaTeX，保留公式正文', () => {
        const raw = '{"questionText":"求 \\frac{1}{2}","answerText":"\\sqrt{2}","analysis":"\\theta \\alpha \\begin{aligned}","comment":"\\neq \\cdot \\left \\times"}';
        expect(extractJsonObject(raw)).toEqual({
            questionText: '求 \\frac{1}{2}',
            answerText: '\\sqrt{2}',
            analysis: '\\theta \\alpha \\begin{aligned}',
            comment: '\\neq \\cdot \\left \\times',
        });
    });

    it('保留合法 JSON 的换行转义', () => {
        expect(extractJsonObject('{"text":"第一行\\n第二行"}')).toEqual({ text: '第一行\n第二行' });
    });

    it('字段内嵌代码块时按最外层花括号解析，不被内层围栏截断', () => {
        const raw = '```json\n{"questionText":"示例：\\n```js\\nconst a = 1\\n```","answerText":"A"}\n```';
        expect(extractJsonObject(raw)).toEqual({ questionText: '示例：\n```js\nconst a = 1\n```', answerText: 'A' });
    });
});

describe('掌握概率解析与学科规范化', () => {
    it('兼容代码块和前后多余文字，并过滤推理模型的思考块', () => {
        expect(extractJsonObject('结果：```json\n{"a": 1}\n```')).toEqual({ a: 1 });
        expect(extractJsonObject('<think>{"a": 999}</think>{"a": 1}')).toEqual({ a: 1 });
        expect(stripThinkingTags('<thinking>先草稿演算\n<question_text>伪题干</question_text></thinking><question_text>真题干</question_text>')).toBe('<question_text>真题干</question_text>');
        expect(parseMasteryEvaluation('好的 {"probability": "64", "reason": "一般"} 以上')).toEqual({ probability: 0.64, reason: '一般' });
    });

    it('缺少理由或概率越界时报错', () => {
        expect(() => parseMasteryEvaluation('{"probability": 50}')).toThrow();
        expect(() => parseMasteryEvaluation('{"probability": -1, "reason": "x"}')).toThrow();
    });

    it('只接受预设学科', () => {
        expect(normalizeSubject(' 物理 ')).toBe('物理');
        expect(normalizeSubject('天文')).toBeUndefined();
        expect(normalizeSubject(null)).toBeUndefined();
    });
});

describe('试卷逐题批改结果解析', () => {
    it('兼容代码块并保留多小问逐问结果，得分取整', () => {
        const text = '```json\n{"verdict":"partial","score":"72.6","comment":"过程缺一步","subResults":[{"index":"1","verdict":"correct","score":100,"comment":"第一问正确"},{"index":2,"verdict":"wrong","score":20.4,"comment":"第二问计算错误"}]}\n```';
        expect(parseExamAnswerGrading(text)).toEqual({
            verdict: 'partial', score: 73, comment: '过程缺一步',
            subResults: [
                { index: 1, verdict: 'correct', score: 100, comment: '第一问正确' },
                { index: 2, verdict: 'wrong', score: 20, comment: '第二问计算错误' },
            ],
        });
    });

    it('缺少 subResults 时按无小问处理', () => {
        expect(parseExamAnswerGrading('{"verdict":"wrong","score":0,"comment":"未作答"}').subResults).toEqual([]);
    });

    it('非法判定、越界得分或缺少评语时报错', () => {
        expect(() => parseExamAnswerGrading('{"verdict":"unknown","score":50,"comment":"x"}')).toThrow();
        expect(() => parseExamAnswerGrading('{"verdict":"correct","score":101,"comment":"x"}')).toThrow();
        expect(() => parseExamAnswerGrading('{"verdict":"correct","score":50}')).toThrow();
    });
});

describe('知识点选取结果解析', () => {
    const allowed = ['植树问题', '鸡兔同笼', '相遇问题', '追及问题', '年龄问题', '周期问题初步'];

    it('只保留清单内的标签，去重并限制 5 个', () => {
        const text = '{"tags": [" 植树问题", "自创知识点", "植树问题", "鸡兔同笼", "相遇问题", "追及问题", "年龄问题", "周期问题初步"]}';
        expect(parseTagSuggestion(text, allowed).tags).toEqual(['植树问题', '鸡兔同笼', '相遇问题', '追及问题', '年龄问题']);
    });

    it('格式不正确时报错', () => {
        expect(() => parseTagSuggestion('{"tag": "植树问题"}', allowed)).toThrow();
    });
});

describe('parseDifficultyStars', () => {
    it.each([
        [3, 3], ['4', 4], [' 2 星 ', 2], ['★★★', 3], ['⭐⭐⭐⭐⭐', 5], ['3.4', 3], [4.6, 5],
    ])('识别 %j 为 %i 星', (input, expected) => {
        expect(parseDifficultyStars(input)).toBe(expected);
    });

    it.each([[0], [6], ['七星'], [''], [null], [undefined], [Number.NaN], [{}]])('无法识别或越界的 %j 返回 null', (input) => {
        expect(parseDifficultyStars(input)).toBeNull();
    });

    it('知识点建议同时解析难度星级，缺失时为 null', () => {
        expect(parseTagSuggestion('{"tags": ["植树问题"], "difficultyStars": 4}', ['植树问题'])).toEqual({ tags: ['植树问题'], difficultyStars: 4, questionType: null });
        expect(parseTagSuggestion('{"tags": ["植树问题"]}', ['植树问题']).difficultyStars).toBeNull();
    });

    it('题目结构允许 1~5 的整数或空，不允许越界', () => {
        const base = { questionText: 'q', answerText: 'a', analysis: 'x', subject: '数学', knowledgePoints: [] };
        expect(ParsedQuestionSchema.safeParse({ ...base, difficultyStars: 3 }).success).toBe(true);
        expect(ParsedQuestionSchema.safeParse({ ...base, difficultyStars: null }).success).toBe(true);
        expect(ParsedQuestionSchema.safeParse({ ...base, difficultyStars: 6 }).success).toBe(false);
    });
});

describe('parseQuestionType', () => {
    it.each([
        ['single_choice', 'single_choice'],
        ['multiple_choice', 'multiple_choice'],
        ['true_false', 'true_false'],
        ['fill_blank', 'fill_blank'],
        ['calculation', 'calculation'],
        ['solution', 'solution'],
        ['reading', 'reading'],
        ['cloze', 'cloze'],
        ['writing', 'writing'],
        ['other', 'other'],
        // 中文名也能识别
        ['单选题', 'single_choice'],
        ['多选题', 'multiple_choice'],
        ['判断题', 'true_false'],
        ['填空题', 'fill_blank'],
        ['计算题', 'calculation'],
        ['解答题', 'solution'],
        ['阅读理解', 'reading'],
        ['完形填空', 'cloze'],
        ['写作', 'writing'],
        ['其他', 'other'],
        // 英文别名
        ['Single Choice', 'single_choice'],
        ['fill in the blank', 'fill_blank'],
        // 大小写与空白
        ['  Single_Choice  ', 'single_choice'],
    ])('识别 %j 为 %j', (input, expected) => {
        expect(parseQuestionType(input)).toBe(expected);
    });

    it.each([[''], ['未知题型'], [null], [undefined], [123], [{}], ['single_choice_extra']])('无法识别的 %j 返回 null', (input) => {
        expect(parseQuestionType(input)).toBeNull();
    });

    it('ParsedQuestionSchema 接受合法 key、中文名与 null，宽松接受非法值', () => {
        const base = { questionText: 'q', answerText: 'a', analysis: 'x', subject: '数学', knowledgePoints: [] };
        expect(ParsedQuestionSchema.safeParse({ ...base, questionType: 'single_choice' }).success).toBe(true);
        expect(ParsedQuestionSchema.safeParse({ ...base, questionType: '单选题' }).success).toBe(true);
        expect(ParsedQuestionSchema.safeParse({ ...base, questionType: null }).success).toBe(true);
        expect(ParsedQuestionSchema.safeParse({ ...base }).success).toBe(true);
        // 非法值不会导致整体解析失败（保存时 normalizeQuestionType 会再规范化）
        expect(ParsedQuestionSchema.safeParse({ ...base, questionType: 'bogus' }).success).toBe(true);
    });
});
