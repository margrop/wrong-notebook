import { describe, expect, it } from "vitest";
import {
    MAX_PRINT_REGION_FRAGMENTS,
    computeQuestionPrintRegions,
    parsePrintRegions,
    serializePrintRegions,
    splitQuestionPrintRegion,
} from "@/lib/exam/exam-regions";

const PAGE = 1000;

describe("试卷打印题目区域", () => {
    it("单页题得到归一化坐标", () => {
        const fragments = splitQuestionPrintRegion(
            { questionId: "q1", top: 100, left: 60, width: 500, height: 200 },
            600,
            PAGE,
        );
        expect(fragments).toHaveLength(1);
        expect(fragments[0].page).toBe(1);
        expect(fragments[0].x).toBeCloseTo(0.1);
        expect(fragments[0].y).toBeCloseTo(0.1);
        expect(fragments[0].w).toBeCloseTo(500 / 600);
        expect(fragments[0].h).toBeCloseTo(0.2);
    });

    it("跨页题按页切成多个片段并覆盖全部高度", () => {
        const fragments = splitQuestionPrintRegion(
            { questionId: "q1", top: 900, left: 0, width: 600, height: 1500 },
            600,
            PAGE,
        );
        expect(fragments).toHaveLength(3);
        expect(fragments.map((fragment) => fragment.page)).toEqual([1, 2, 3]);
        expect(fragments[0].y).toBeCloseTo(0.9);
        expect(fragments[0].h).toBeCloseTo(0.1);
        expect(fragments[1].y).toBe(0);
        expect(fragments[1].h).toBeCloseTo(1);
        expect(fragments[2].y).toBe(0);
        expect(fragments[2].h).toBeCloseTo(0.4);
    });

    it("坐标限制在 0～1，非法宽度或高度不产生片段", () => {
        const fragments = splitQuestionPrintRegion(
            { questionId: "q1", top: 0, left: 700, width: 700, height: 50 },
            600,
            PAGE,
        );
        expect(fragments[0].x).toBeCloseTo(1);
        expect(fragments[0].w).toBeCloseTo(1);
        expect(splitQuestionPrintRegion({ questionId: "q1", top: 0, left: 0, width: 0, height: 10 }, 600, PAGE)).toEqual([]);
        expect(splitQuestionPrintRegion({ questionId: "q1", top: 0, left: 0, width: 10, height: 0 }, 600, PAGE)).toEqual([]);
    });

    it("超过最大片段数的超高题只保留上限", () => {
        const fragments = splitQuestionPrintRegion(
            { questionId: "q1", top: 0, left: 0, width: 600, height: PAGE * (MAX_PRINT_REGION_FRAGMENTS + 5) },
            600,
            PAGE,
        );
        expect(fragments).toHaveLength(MAX_PRINT_REGION_FRAGMENTS);
    });

    it("批量计算跳过无有效片段的题", () => {
        const regions = computeQuestionPrintRegions([
            { questionId: "q1", top: 10, left: 10, width: 100, height: 100 },
            { questionId: "q2", top: 10, left: 10, width: 0, height: 100 },
        ], 600, PAGE);
        expect(regions).toEqual([{ questionId: "q1", fragments: expect.arrayContaining([expect.objectContaining({ page: 1 })]) }]);
    });

    it("序列化与解析可还原，格式非法时返回 null", () => {
        const fragments = [{ page: 1, x: 0.1, y: 0.2, w: 0.8, h: 0.3 }];
        const raw = serializePrintRegions(fragments);
        expect(parsePrintRegions(raw)).toEqual(fragments);
        expect(serializePrintRegions([])).toBeNull();

        for (const invalid of [null, "", "[]", "{", JSON.stringify([{ page: 0, x: 0, y: 0, w: 1, h: 1 }]),
            JSON.stringify([{ page: 1, x: 1.2, y: 0, w: 0.5, h: 0.5 }]),
            JSON.stringify([{ page: 1, x: 0, y: 0, w: 0, h: 0.5 }])]) {
            expect(parsePrintRegions(invalid)).toBeNull();
        }
    });
});
