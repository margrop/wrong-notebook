/**
 * 题内行首字段标记（答案、解析、知识点、难度、题型、错答）的识别与提取。
 * 供文字分题主流程复用；不依赖主入口 text.ts。
 */

import { joinLines } from "./numbering";

// ── 行首标记识别（答案、解析、知识点、难度、错答） ──────────────────────────

const MARK_PATTERNS = {
    answer: /^(?:【\s*(?:参考答案|答案)\s*】|(?:参考答案|答案)\s*[:：]|Answer\s*[:：])\s*(.*)$/i,
    analysis: /^(?:【\s*(?:解析|分析|详解|解答|点评)\s*】|(?:解析|分析|详解|解答|点评)\s*[:：])\s*(.*)$/,
    knowledge: /^(?:【\s*(?:知识点|考点)\s*】|(?:知识点|考点)\s*[:：])\s*(.*)$/,
    difficulty: /^(?:【\s*难度\s*】|难度\s*[:：])\s*(.*)$/,
    questionType: /^(?:【\s*题型\s*】|题型\s*[:：])\s*(.*)$/,
    wrongAnswer: /^(?:【\s*错答\s*】|我的答案\s*[:：]|学生答案\s*[:：])\s*(.*)$/,
} as const;

const DIFFICULTY_WORDS: Record<string, number> = { '易': 1, '较易': 2, '中等': 3, '较难': 4, '难': 5 };

/** 把难度文字解析为 1～5 的整数；无法识别时返回 null */
function parseDifficulty(raw: string): number | null {
    const text = raw.trim();
    if (!text) return null;
    const numeric = text.match(/^(\d{1,2})\s*(?:星|级)?$/);
    if (numeric) {
        const value = Number(numeric[1]);
        return value >= 1 && value <= 5 ? value : null;
    }
    if (/^[★☆]{1,5}$/.test(text)) {
        const filled = (text.match(/★/g) ?? []).length;
        return filled >= 1 ? filled : null;
    }
    if (text in DIFFICULTY_WORDS) return DIFFICULTY_WORDS[text];
    return null;
}

/** 把知识点文字按顿号、中英文逗号/分号拆成数组，去掉空项 */
function parseKnowledgePoints(raw: string): string[] {
    return raw.split(/[、，,；;]/).map((point) => point.trim()).filter(Boolean);
}

export interface ParsedFields {
    answer?: string | null;
    analysis?: string | null;
    knowledgePoints?: string[];
    difficultyStars?: number | null;
    questionType?: string | null;
    wrongAnswer?: string | null;
}

/**
 * 识别一题内部的行首标记，把标记后的内容提取到对应字段并从题干中移除。
 * 无标记时返回空对象，题目文字原样保留。
 */
export function extractMarkedFields(lines: string[]): { text: string; fields: ParsedFields } {
    type FieldKey = keyof typeof MARK_PATTERNS;
    const collected: Record<FieldKey, string[]> = { answer: [], analysis: [], knowledge: [], difficulty: [], questionType: [], wrongAnswer: [] };
    const body: string[] = [];
    let currentKey: FieldKey | null = null;

    for (const line of lines) {
        let matchedKey: FieldKey | null = null;
        for (const key of Object.keys(MARK_PATTERNS) as FieldKey[]) {
            const match = line.match(MARK_PATTERNS[key]);
            if (!match) continue;
            matchedKey = key;
            currentKey = key;
            const rest = match[1].trim();
            if (rest) collected[key].push(rest);
            break;
        }
        if (!matchedKey) {
            if (currentKey && line.trim()) {
                // 同一标记的后续行并入该字段
                collected[currentKey].push(line.trim());
            } else {
                body.push(line);
            }
        }
    }

    const fields: ParsedFields = {};
    const answer = collected.answer.join('\n').trim();
    if (answer) fields.answer = answer;
    const analysis = collected.analysis.join('\n').trim();
    if (analysis) fields.analysis = analysis;
    const knowledge = collected.knowledge.flatMap(parseKnowledgePoints);
    if (knowledge.length) fields.knowledgePoints = knowledge;
    const difficultyText = collected.difficulty.join(' ').trim();
    const difficulty = difficultyText ? parseDifficulty(difficultyText) : null;
    if (difficulty !== null) fields.difficultyStars = difficulty;
    const questionTypeText = collected.questionType.join(' ').trim();
    if (questionTypeText) fields.questionType = questionTypeText;
    const wrongAnswer = collected.wrongAnswer.join('\n').trim();
    if (wrongAnswer) fields.wrongAnswer = wrongAnswer;

    return { text: joinLines(body), fields };
}
