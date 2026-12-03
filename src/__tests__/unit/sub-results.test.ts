import { describe, expect, it } from "vitest";
import {
    aggregateSubResults,
    deriveSubResultOutcome,
    missingSubQuestionIndexes,
    normalizeSubResults,
    normalizeSubResultScore,
    normalizeStoredSubResults,
    parseSubResults,
    serializeSubResults,
    sumSubResultScores,
} from "@/lib/question/sub-results";

const questions = [{ index: 1 }, { index: 2 }];

describe("逐小问结果规范化", () => {
    it("按序号排序并保留首次出现，忽略非法项", () => {
        const results = normalizeSubResults([
            { index: 2, result: "wrong", score: 1.5, mistakeAnalysis: " 符号写反 " },
            { index: 1, result: "correct", score: 2 },
            { index: 1, result: "wrong", score: 9 },
            { index: 3, result: "correct" },
            { index: 0, result: "correct" },
            { index: 1, result: "partial" },
        ]);
        expect(results).toEqual([
            { index: 1, result: "correct", score: 2, wrongAnswerText: null, mistakeAnalysis: null },
            { index: 2, result: "wrong", score: 1.5, wrongAnswerText: null, mistakeAnalysis: "符号写反" },
            { index: 3, result: "correct", score: null, wrongAnswerText: null, mistakeAnalysis: null },
        ]);
    });

    it("按当前小问边界过滤序号", () => {
        expect(normalizeSubResults([{ index: 1, result: "correct" }, { index: 3, result: "wrong" }], questions))
            .toEqual([{ index: 1, result: "correct", score: null, wrongAnswerText: null, mistakeAnalysis: null }]);
    });

    it("分值限定 0~1000 且最多一位小数", () => {
        expect(normalizeSubResultScore(0)).toBe(0);
        expect(normalizeSubResultScore(2.5)).toBe(2.5);
        expect(normalizeSubResultScore(2.55)).toBeNull();
        expect(normalizeSubResultScore(-1)).toBeNull();
        expect(normalizeSubResultScore(1001)).toBeNull();
        expect(normalizeSubResultScore("2")).toBeNull();
    });

    it("解析损坏 JSON 返回空数组，序列化空结果写 null", () => {
        expect(parseSubResults("not json")).toEqual([]);
        expect(parseSubResults(null)).toEqual([]);
        expect(serializeSubResults([])).toBeNull();
        expect(normalizeStoredSubResults("not json")).toBeNull();
        expect(normalizeStoredSubResults(null)).toBeNull();
    });

    it("备份导入按序号对齐并重新序列化", () => {
        const stored = normalizeStoredSubResults(JSON.stringify([
            { index: 2, result: "wrong", score: 0, wrongAnswerText: "y=1" },
            { index: 1, result: "correct" },
        ]));
        expect(stored).toBe(JSON.stringify([
            { index: 1, result: "correct", score: null, wrongAnswerText: null, mistakeAnalysis: null },
            { index: 2, result: "wrong", score: 0, wrongAnswerText: "y=1", mistakeAnalysis: null },
        ]));
    });
});

describe("整题汇总", () => {
    it("全部做对为 correct，全部不会为 not_attempted，混合为 wrong", () => {
        expect(aggregateSubResults([
            { index: 1, result: "correct", score: null, wrongAnswerText: null, mistakeAnalysis: null },
            { index: 2, result: "correct", score: null, wrongAnswerText: null, mistakeAnalysis: null },
        ])).toBe("correct");
        expect(aggregateSubResults([
            { index: 1, result: "not_attempted", score: null, wrongAnswerText: null, mistakeAnalysis: null },
        ])).toBe("not_attempted");
        expect(aggregateSubResults([
            { index: 1, result: "correct", score: null, wrongAnswerText: null, mistakeAnalysis: null },
            { index: 2, result: "wrong", score: null, wrongAnswerText: null, mistakeAnalysis: null },
        ])).toBe("wrong");
        expect(aggregateSubResults([])).toBeNull();
    });

    it("得分合计与整题结果一致", () => {
        const results = normalizeSubResults([
            { index: 1, result: "correct", score: 4 },
            { index: 2, result: "wrong", score: 2.5 },
        ]);
        expect(sumSubResultScores(results)).toBe(6.5);
        expect(deriveSubResultOutcome(results)).toEqual({ result: "wrong", isCorrect: false, score: 6.5 });
    });

    it("未设分值时整题得分为 null", () => {
        const results = normalizeSubResults([{ index: 1, result: "correct" }, { index: 2, result: "correct" }]);
        expect(sumSubResultScores(results)).toBeNull();
        expect(deriveSubResultOutcome(results)).toEqual({ result: "correct", isCorrect: true, score: null });
    });

    it("列出缺少结果的小问序号", () => {
        expect(missingSubQuestionIndexes(normalizeSubResults([{ index: 2, result: "wrong" }]), questions)).toEqual([1]);
        expect(missingSubQuestionIndexes(normalizeSubResults([{ index: 1, result: "correct" }, { index: 2, result: "wrong" }]), questions)).toEqual([]);
    });
});
