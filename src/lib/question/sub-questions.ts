import { z } from "zod";
import { parseJsonValue } from "@/lib/ai/json";

/** 单题最多拆分的小问数；超出时只保留前 10 问，与圈码编号一致 */
export const MAX_SUB_QUESTIONS = 10;
export const MAX_SUB_QUESTION_STEM_LENGTH = 5000;
export const MAX_SUB_QUESTION_ANSWER_LENGTH = 5000;
/** 单个小问最多关联的知识点数（与整题标签上限一致） */
export const MAX_SUB_QUESTION_TAGS = 5;
export const MAX_SUB_QUESTION_TAG_LENGTH = 200;

/** 一个小问的结构化内容；整题题干、原图与来源仍保存在 ErrorItem 上 */
export interface SubQuestion {
    /** 小问序号，按数组顺序从 1 开始 */
    index: number;
    /** 该小问本身的题干（不含整题公共题干与顶层题号） */
    stem: string;
    /** 该小问的最终答案；为空表示答案仍写在整题答案中 */
    answer: string;
    /** 该小问的核心知识点标签名；旧数据为空 */
    tags?: string[];
    /** 该小问的辅助知识点标签名；旧数据为空 */
    auxTags?: string[];
}

export const SubQuestionSchema = z.object({
    index: z.coerce.number().int().min(1).max(MAX_SUB_QUESTIONS),
    stem: z.string().trim().min(1).max(MAX_SUB_QUESTION_STEM_LENGTH),
    answer: z.string().trim().max(MAX_SUB_QUESTION_ANSWER_LENGTH).default(""),
    tags: z.array(z.string().trim().min(1).max(MAX_SUB_QUESTION_TAG_LENGTH)).max(MAX_SUB_QUESTION_TAGS).optional(),
    auxTags: z.array(z.string().trim().min(1).max(MAX_SUB_QUESTION_TAG_LENGTH)).max(MAX_SUB_QUESTION_TAGS).optional(),
});

/** 小问编号：全角（1）任意位置，半角 (1) 只认行首或句读之后，圈码①～⑩ */
const PART_MARK_FULL = /（\s*(\d{1,2})\s*）/g;
const PART_MARK_HALF = /(^|[\n。；;：:？?！!]\s*)\(\s*(\d{1,2})\s*\)/g;
const CIRCLED_NUMBERS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'] as const;

interface PartMark {
    start: number;
    end: number;
    index: number;
}

/** 找出题干中的小问起始位置；同一编号重复出现只保留第一次 */
function collectPartMarks(text: string): PartMark[] {
    const marks: PartMark[] = [];
    const seen = new Set<number>();
    const add = (mark: PartMark) => {
        if (seen.has(mark.index)) return;
        seen.add(mark.index);
        marks.push(mark);
    };
    for (const match of text.matchAll(PART_MARK_FULL)) {
        add({ start: match.index, end: match.index + match[0].length, index: Number(match[1]) });
    }
    for (const match of text.matchAll(PART_MARK_HALF)) {
        // 半角编号前面会带上句读或换行，标记本身从括号开始
        const prefix = match[1];
        const start = match.index + prefix.length;
        add({ start, end: match.index + match[0].length, index: Number(match[2]) });
    }
    for (const match of text.matchAll(/[①②③④⑤⑥⑦⑧⑨⑩]/gu)) {
        const index = CIRCLED_NUMBERS.indexOf(match[0] as (typeof CIRCLED_NUMBERS)[number]) + 1;
        add({ start: match.index, end: match.index + match[0].length, index });
    }
    return marks.sort((a, b) => a.start - b.start);
}

/** 按小问标记切出各问正文；标记之间的公共前缀留在整题题干中 */
function sliceByMarks(text: string, marks: PartMark[]): string[] {
    return marks.map((mark, position) => text.slice(mark.end, marks[position + 1]?.start ?? text.length).trim());
}

/**
 * 从整题题干与答案中按 (1)(2)、①② 等编号拆出小问。
 * 少于两个不同编号时返回空数组；答案按同数量标记逐问对应，对不上时留空。
 */
export function splitSubQuestions(questionText: string | null | undefined, answerText: string | null | undefined): SubQuestion[] {
    const text = (questionText || "").trim();
    if (!text) return [];
    const marks = collectPartMarks(text);
    if (marks.length < 2) return [];
    const stems = sliceByMarks(text, marks);
    const answerMarks = collectPartMarks((answerText || "").trim());
    // 答案段末尾的分隔句读属于下一问标记，去掉后再写入各问答案
    const answers = answerMarks.length === marks.length
        ? sliceByMarks(answerText || "", answerMarks).map((answer) => answer.replace(/[；;，,、\s]+$/, ""))
        : [];
    return stems
        .map((stem, position) => ({
            index: position + 1,
            stem,
            answer: answers[position] || "",
        }))
        .filter((question) => question.stem.length > 0)
        .slice(0, MAX_SUB_QUESTIONS);
}

/** 解析并规范化小问 JSON；空值、非法 JSON 或全部无效时返回空数组 */
export function parseSubQuestions(raw: string | null | undefined): SubQuestion[] {
    if (!raw) return [];
    try {
        return normalizeSubQuestions(parseJsonValue(raw));
    } catch {
        return [];
    }
}

/** 标签名去重、去空白并限制数量；空列表返回空数组 */
function normalizeSubQuestionTags(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return [...new Set(value
        .filter((tag): tag is string => typeof tag === "string")
        .map((tag) => tag.trim())
        .filter(Boolean))].slice(0, MAX_SUB_QUESTION_TAGS);
}

/** 小问的核心与辅助知识点合并去重，供整题标签汇总与统计使用 */
export function subQuestionTagNames(question: SubQuestion): string[] {
    return [...new Set([
        ...normalizeSubQuestionTags(question.tags),
        ...normalizeSubQuestionTags(question.auxTags),
    ])];
}

/** 规范化小问列表：忽略无效项、按顺序重编号，最多保留 10 问 */
export function normalizeSubQuestions(value: unknown): SubQuestion[] {
    if (typeof value === "string") return parseSubQuestions(value);
    if (!Array.isArray(value)) return [];
    // 逐项校验：空题干等无效项只丢弃自身，不拖累同组其他小问；超过上限先截断
    return value
        .slice(0, MAX_SUB_QUESTIONS)
        .flatMap((question) => {
            const parsed = SubQuestionSchema.safeParse(question);
            return parsed.success ? [parsed.data] : [];
        })
        .map((question, position) => {
            const tags = normalizeSubQuestionTags(question.tags);
            const auxTags = normalizeSubQuestionTags(question.auxTags);
            return {
                index: position + 1,
                stem: question.stem.trim(),
                answer: question.answer.trim(),
                // 旧数据没有小问标签时不写出空数组，保持 JSON 与历史一致
                ...(tags.length > 0 ? { tags } : {}),
                ...(auxTags.length > 0 ? { auxTags } : {}),
            };
        });
}

/** 序列化为数据库字段；没有小问时写 null，旧单问题目保持原行为 */
export function serializeSubQuestions(value: unknown): string | null {
    const questions = normalizeSubQuestions(value);
    return questions.length > 0 ? JSON.stringify(questions) : null;
}

/** 备份导入校验：格式不合法时按无小问处理，旧版备份不报错 */
export function normalizeStoredSubQuestions(raw: unknown): string | null {
    if (typeof raw !== "string" || !raw.trim()) return null;
    return serializeSubQuestions(raw);
}
