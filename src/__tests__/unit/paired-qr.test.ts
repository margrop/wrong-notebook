import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { scanExamQrAnchors } from "@/components/exam/answer-upload/image-processing";
import { examQuestionQrPayload, parseExamQuestionQrPayload } from "@/lib/exam/exam-qr";
import { pairedCrops } from "@/lib/exam/paired-qr";

describe("整题双码定位", () => {
    it("斜拍时沿纸面左右各外扩 15mm", () => {
        // 每毫米 4 像素，纸面水平向右下倾斜。二维码含静区 25 模块。
        const point = (x: number, y: number) => ({ x: (160 + x * 4) / 1000, y: (80 + y * 4 + x) / 800 });
        function marker(x: number, y: number) {
            return { questionId: "q", moduleCount: 21, corners: {
                topLeft: point(x + 2, y + 2), topRight: point(x + 23, y + 2),
                bottomLeft: point(x + 2, y + 23), bottomRight: point(x + 23, y + 23),
            } };
        }
        const [crop] = pairedCrops([marker(155, 0), { ...marker(0, 75), end: true }], 1000, 800);
        expect(crop.quad.topLeft.x).toBeCloseTo(100);
        expect(crop.quad.topLeft.y).toBeCloseTo(65);
        expect(crop.quad.bottomLeft.x).toBeCloseTo(100);
        expect(crop.quad.bottomLeft.y).toBeCloseTo(465);
        expect(crop.quad.topRight.x).toBeCloseTo(940);
        expect(crop.quad.bottomRight.x).toBeCloseTo(940);
        expect(crop.quad.topRight.y).toBeCloseTo(275);
        expect(crop.quad.bottomRight.y).toBeCloseTo(675);
    });

    it("严格校验收尾标志", () => {
        expect(parseExamQuestionQrPayload("WN1|p|q|END")).toEqual({ paperId: "p", questionId: "q", end: true });
        expect(parseExamQuestionQrPayload("WN1|p|q|END|")).toBeNull();
    });

    it("无需打印坐标即可从多题照片扫码裁剪，支持旋转并拒绝缺码或重复码", () => {
        const width = 900, height = 1200;
        const data = new Uint8ClampedArray(width * height * 4).fill(255);
        const paper = "p".repeat(25);
        const ids = ["a".repeat(25), "b".repeat(25)];
        for (const [i, id] of ids.entries()) {
            for (const end of [false, true]) {
                const { size, data: bits } = QRCode.create(examQuestionQrPayload(paper, id, end), { errorCorrectionLevel: "M" }).modules;
                const step = end ? 3 : 4;
                const left = end ? 50 : 850 - (size + 4) * step;
                const top = 50 + i * 560 + (end ? 500 - (size + 4) * step : 0);
                bits.forEach((bit, index) => {
                    if (!bit) return;
                    const x = left + (index % size + 2) * step;
                    const y = top + (Math.floor(index / size) + 2) * step;
                    for (let row = y; row < y + step; row++) {
                        for (let col = x; col < x + step; col++) {
                            const offset = (row * width + col) * 4;
                            data.fill(0, offset, offset + 3);
                        }
                    }
                });
            }
        }
        const scanned = scanExamQrAnchors({ width, height, data } as ImageData, paper);
        expect(scanned).toHaveLength(4);
        for (const [i, id] of ids.entries()) {
            const pair = scanned.filter(a => a.questionId === id);
            expect(pairedCrops(pair.slice(1), width, height)).toEqual([]);
            expect(pairedCrops([...pair, pair[0]], width, height)).toEqual([]);
            const crop = pairedCrops(scanned, width, height).find(c => c.questionId === id)!;
            // 800 像素正文应两边各扩 66.7 像素，但照片两侧各剩 50 像素。
            expect(crop.quad.topLeft.x).toBeCloseTo(0);
            expect(crop.quad.bottomLeft.x).toBeCloseTo(0);
            expect(crop.quad.topRight.x).toBeCloseTo(width);
            expect(crop.quad.bottomRight.x).toBeCloseTo(width);
            expect(Math.abs(crop.width - 900)).toBeLessThan(10);
            expect(Math.abs(crop.height - 500)).toBeLessThan(10);
            expect(Math.abs(crop.quad.topLeft.y - (50 + i * 560))).toBeLessThan(10);
            for (const anchor of pair) {
                for (const p of Object.values(anchor.corners)) [p.x, p.y] = [1 - p.y, p.x];
            }
            expect(pairedCrops(pair, height, width)[0].width).toBe(crop.width);
        }
    });
});
