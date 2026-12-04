import { describe, expect, it } from "vitest";
import {
    MAX_SUB_QUESTIONS,
    normalizeStoredSubQuestions,
    normalizeSubQuestions,
    parseSubQuestions,
    serializeSubQuestions,
    splitSubQuestions,
    subQuestionTagNames,
} from "@/lib/question/sub-questions";

describe("splitSubQuestions", () => {
    it("按全角（1）（2）拆分小问并保留公共前缀在整题题干", () => {
        const questions = splitSubQuestions("如图，在△ABC 中：\n（1）作出轴对称图形；\n（2）求 PA+PB 的最小值。", "");
        expect(questions).toEqual([
            { index: 1, stem: "作出轴对称图形；", answer: "" },
            { index: 2, stem: "求 PA+PB 的最小值。", answer: "" },
        ]);
    });

    it("按圈码①②拆分小问", () => {
        const questions = splitSubQuestions("①化简表达式；②求最大值。", "");
        expect(questions.map((question) => question.stem)).toEqual(["化简表达式；", "求最大值。"]);
    });

    it("答案按同样数量的小问编号逐问对应", () => {
        const questions = splitSubQuestions(
            "（1）求 x；\n（2）求 y。",
            "（1）x = 3\n（2）y = 5",
        );
        expect(questions).toEqual([
            { index: 1, stem: "求 x；", answer: "x = 3" },
            { index: 2, stem: "求 y。", answer: "y = 5" },
        ]);
    });

    it("答案编号数量对不上时保留题干拆分、答案留空", () => {
        const questions = splitSubQuestions("（1）求 x；\n（2）求 y。", "x = 3");
        expect(questions.every((question) => question.answer === "")).toBe(true);
    });

    it("半角 (1) 只在行首或句读后识别，不把 f(1) 当作小问", () => {
        expect(splitSubQuestions("求 f(1) 与 f(2) 的值。", "")).toEqual([]);
        const questions = splitSubQuestions("求下列各值。\n(1) f(1)\n(2) f(2)", "");
        expect(questions.map((question) => question.stem)).toEqual(["f(1)", "f(2)"]);
    });

    it("少于两个不同编号时返回空数组", () => {
        expect(splitSubQuestions("（1）只有一问。", "")).toEqual([]);
        expect(splitSubQuestions("普通单问题目。", "")).toEqual([]);
        expect(splitSubQuestions(null, null)).toEqual([]);
    });
});

describe("parseSubQuestions / normalizeSubQuestions", () => {
    it("解析合法 JSON 并顺序重编号", () => {
        const raw = JSON.stringify([
            { index: 2, stem: "第二问", answer: "2" },
            { index: 1, stem: "第一问", answer: "1" },
        ]);
        expect(parseSubQuestions(raw)).toEqual([
            { index: 1, stem: "第二问", answer: "2" },
            { index: 2, stem: "第一问", answer: "1" },
        ]);
    });

    it("非法 JSON 或空值返回空数组", () => {
        expect(parseSubQuestions("not-json")).toEqual([]);
        expect(parseSubQuestions(null)).toEqual([]);
        expect(parseSubQuestions("")).toEqual([]);
    });

    it("单反斜杠 LaTeX 小问 JSON 可解析且公式保留", () => {
        const raw = '[{"index":1,"stem":"求 \\sqrt{2} 的值","answer":"\\frac{1}{2}"}]';
        expect(parseSubQuestions(raw)).toEqual([{ index: 1, stem: "求 \\sqrt{2} 的值", answer: "\\frac{1}{2}" }]);
    });

    it("忽略空题干并去掉首尾空白", () => {
        expect(normalizeSubQuestions([
            { index: 1, stem: "  第一问  ", answer: " 答案 " },
            { index: 2, stem: "   ", answer: "空" },
        ])).toEqual([{ index: 1, stem: "第一问", answer: "答案" }]);
    });

    it("保留逐问核心与辅助知识点并去重", () => {
        const parsed = parseSubQuestions(JSON.stringify([
            { index: 1, stem: "作轴对称图形", answer: "图略", tags: ["轴对称", " 轴对称 "], auxTags: ["坐标系"] },
            { index: 2, stem: "求 PA+PB 最小", answer: "P 点", tags: ["将军饮马"] },
        ]));
        expect(parsed[0].tags).toEqual(["轴对称"]);
        expect(parsed[0].auxTags).toEqual(["坐标系"]);
        expect(parsed[1].auxTags).toBeUndefined();
        expect(subQuestionTagNames(parsed[0])).toEqual(["轴对称", "坐标系"]);
        // 旧数据没有标签时不写出空数组
        expect(parseSubQuestions(serializeSubQuestions(parsed))).toEqual(parsed);
    });

    it("超过上限时只保留前 10 问", () => {
        const many = Array.from({ length: MAX_SUB_QUESTIONS + 2 }, (_, position) => ({
            index: position + 1,
            stem: `第${position + 1}问`,
            answer: "",
        }));
        expect(normalizeSubQuestions(many)).toHaveLength(MAX_SUB_QUESTIONS);
    });
});

describe("serializeSubQuestions / normalizeStoredSubQuestions", () => {
    it("没有小问时序列化为 null，旧单问题目保持空", () => {
        expect(serializeSubQuestions([])).toBeNull();
        expect(serializeSubQuestions(null)).toBeNull();
    });

    it("序列化后可原样解析", () => {
        const stored = serializeSubQuestions([{ index: 1, stem: "第一问", answer: "1" }]);
        expect(parseSubQuestions(stored)).toEqual([{ index: 1, stem: "第一问", answer: "1" }]);
    });

    it("导入旧备份的非法字段时按无小问处理", () => {
        expect(normalizeStoredSubQuestions(undefined)).toBeNull();
        expect(normalizeStoredSubQuestions("bad-json")).toBeNull();
        expect(normalizeStoredSubQuestions(JSON.stringify([{ index: 1, stem: "问", answer: "" }])))
            .toBe(JSON.stringify([{ index: 1, stem: "问", answer: "" }]));
    });
});
