import { describe, expect, it } from "vitest";
import {
    MIN_QR_MODULE_COUNT,
    applyHomography,
    homographyToQuad,
    parseQrAnchors,
    planPageAnswerCrops,
    qrDataFraction,
    serializeQrAnchors,
    warpQuadrilateral,
} from "@/lib/exam/exam-answer-crop";
import type { NormalizedQrAnchor, PhotoQuad, PixelImage } from "@/lib/exam/exam-answer-crop";
import type { PrintRegionFragment } from "@/lib/exam/exam-regions";

const PHOTO = { width: 1000, height: 1000 };

/** 照片 1000×1000 中二维码数据区宽 42px、高 20.16px，中心 (500,500) */
const anchor: NormalizedQrAnchor = {
    questionId: "q1",
    moduleCount: 21,
    corners: {
        topLeft: { x: (500 - 21) / 1000, y: (500 - 10.08) / 1000 },
        topRight: { x: (500 + 21) / 1000, y: (500 - 10.08) / 1000 },
        bottomRight: { x: (500 + 21) / 1000, y: (500 + 10.08) / 1000 },
        bottomLeft: { x: (500 - 21) / 1000, y: (500 + 10.08) / 1000 },
    },
};

/** 锚点题目的二维码矩形：宽 0.05、高 0.024（数据区占比 21/25） */
const marker: PrintRegionFragment = { page: 1, x: 0.525, y: 0.2, w: 0.05, h: 0.024 };
const region: PrintRegionFragment = { page: 1, x: 0.1, y: 0.1, w: 0.5, h: 0.2 };

describe("二维码锚点换算", () => {
    it("数据区占比扣除四周静区", () => {
        expect(qrDataFraction(21)).toBeCloseTo(21 / 25);
        expect(qrDataFraction(25)).toBeCloseTo(25 / 29);
    });

    it("序列化与解析锚点，格式非法时返回 null", () => {
        const raw = serializeQrAnchors([anchor]);
        expect(parseQrAnchors(raw)).toEqual([anchor]);
        expect(serializeQrAnchors([])).toBeNull();
        for (const invalid of [null, "", "{", "[]", JSON.stringify([{ questionId: "q1", moduleCount: MIN_QR_MODULE_COUNT - 1, corners: anchor.corners }]),
            JSON.stringify([{ questionId: "q1", moduleCount: 25, corners: { topLeft: { x: 1.5, y: 0 }, topRight: { x: 1, y: 0 }, bottomRight: { x: 1, y: 1 }, bottomLeft: { x: 0, y: 1 } } }])]) {
            expect(parseQrAnchors(invalid)).toBeNull();
        }
    });
});

describe("作答区域配准", () => {
    it("按锚点比例把打印区域还原到照片像素", () => {
        const crops = planPageAnswerCrops(
            [{ questionId: "q2", fragments: [region] }],
            [anchor],
            [{ questionId: "q1", marker }],
            1,
            PHOTO.width,
            PHOTO.height,
        );
        expect(crops).toHaveLength(1);
        expect(crops[0].questionId).toBe("q2");
        expect(crops[0].quad.topLeft.x).toBeCloseTo(50);
        expect(crops[0].quad.topLeft.y).toBeCloseTo(388);
        expect(crops[0].quad.topRight.x).toBeCloseTo(550);
        expect(crops[0].quad.bottomRight.y).toBeCloseTo(588);
        expect(crops[0].quad.bottomLeft.x).toBeCloseTo(50);
        expect(crops[0].width).toBe(500);
        expect(crops[0].height).toBe(200);
    });

    it("只处理本页片段，跨页题只取本页部分", () => {
        const fragments = [region, { page: 2, x: 0, y: 0, w: 1, h: 0.3 }];
        const crops = planPageAnswerCrops(
            [{ questionId: "q2", fragments }],
            [anchor],
            [{ questionId: "q1", marker }],
            1,
            PHOTO.width,
            PHOTO.height,
        );
        expect(crops.map((crop) => crop.height)).toEqual([200]);
    });

    it("没有同页锚点或锚点尺寸异常时跳过", () => {
        expect(planPageAnswerCrops([{ questionId: "q2", fragments: [region] }], [], [{ questionId: "q1", marker }], 1, PHOTO.width, PHOTO.height)).toEqual([]);
        expect(planPageAnswerCrops([{ questionId: "q2", fragments: [region] }], [anchor], [{ questionId: "q1", marker: { ...marker, page: 2 } }], 1, PHOTO.width, PHOTO.height)).toEqual([]);
        const flat: NormalizedQrAnchor = { ...anchor, corners: { topLeft: anchor.corners.topLeft, topRight: anchor.corners.topLeft, bottomRight: anchor.corners.topLeft, bottomLeft: anchor.corners.topLeft } };
        expect(planPageAnswerCrops([{ questionId: "q2", fragments: [region] }], [flat], [{ questionId: "q1", marker }], 1, PHOTO.width, PHOTO.height)).toEqual([]);
    });

    it("切图最长边超过上限时等比缩小输出尺寸", () => {
        const bigRegion: PrintRegionFragment = { page: 1, x: 0, y: 0, w: 1, h: 1 };
        const crops = planPageAnswerCrops(
            [{ questionId: "q2", fragments: [bigRegion] }],
            [anchor],
            [{ questionId: "q1", marker }],
            1,
            PHOTO.width,
            PHOTO.height,
            300,
        );
        expect(crops[0].width).toBe(300);
        expect(crops[0].height).toBe(300);
    });
});

describe("透视校正", () => {
    const identityQuad = (width: number, height: number): PhotoQuad => ({
        topLeft: { x: 0, y: 0 },
        topRight: { x: width, y: 0 },
        bottomRight: { x: width, y: height },
        bottomLeft: { x: 0, y: height },
    });

    it("矩形到自身四角的变换为恒等映射", () => {
        const homography = homographyToQuad(100, 50, identityQuad(100, 50));
        expect(homography).not.toBeNull();
        expect(applyHomography(homography!, 0, 0)).toEqual({ x: 0, y: 0 });
        expect(applyHomography(homography!, 100, 0).x).toBeCloseTo(100);
        expect(applyHomography(homography!, 100, 50).y).toBeCloseTo(50);
    });

    it("透视四边形四角映射正确", () => {
        const quad: PhotoQuad = {
            topLeft: { x: 10, y: 5 },
            topRight: { x: 120, y: 8 },
            bottomRight: { x: 110, y: 70 },
            bottomLeft: { x: 4, y: 60 },
        };
        const homography = homographyToQuad(80, 40, quad);
        expect(homography).not.toBeNull();
        for (const [x, y, expected] of [
            [0, 0, quad.topLeft],
            [80, 0, quad.topRight],
            [80, 40, quad.bottomRight],
            [0, 40, quad.bottomLeft],
        ] as const) {
            const mapped = applyHomography(homography!, x, y);
            expect(mapped.x).toBeCloseTo(expected.x);
            expect(mapped.y).toBeCloseTo(expected.y);
        }
    });

    it("单色照片透视裁剪后保持原色", () => {
        const image: PixelImage = { width: 10, height: 10, channels: 4, data: Array.from({ length: 400 }, (_, index) => index % 4 === 3 ? 255 : 100) };
        const output = warpQuadrilateral(image, identityQuad(10, 10), 4, 4);
        expect(output).toHaveLength(64);
        for (let index = 0; index < output.length; index += 4) {
            expect(output[index]).toBe(100);
            expect(output[index + 3]).toBe(255);
        }
        const perspective = warpQuadrilateral(image, {
            topLeft: { x: 0, y: 0 },
            topRight: { x: 9, y: 0 },
            bottomRight: { x: 10, y: 9 },
            bottomLeft: { x: 0, y: 9 },
        }, 3, 3);
        expect(perspective[0]).toBe(100);
    });
});
