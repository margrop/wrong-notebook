// @vitest-environment node
/**
 * docx 解压加固：只解压解析所需部件，并拒绝超过单件/累计上限的 Zip 炸弹。
 */
import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { unzipDocx } from "@/lib/import/file-parsers/docx/docx-xml";

const encoder = new TextEncoder();
const documentXml = encoder.encode("<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"/>");
const MB = 1024 * 1024;

describe("unzipDocx", () => {
    it("只解压主文档、样式、关系与媒体，忽略无关部件", () => {
        const entries = unzipDocx(zipSync({
            "word/document.xml": documentXml,
            "word/styles.xml": encoder.encode("<styles/>"),
            "word/media/pic.png": new Uint8Array([1, 2, 3]),
            "customXml/item1.xml": encoder.encode("<item/>"),
            "docProps/core.xml": encoder.encode("<core/>"),
        }));
        expect(Object.keys(entries).sort()).toEqual([
            "word/document.xml",
            "word/media/pic.png",
            "word/styles.xml",
        ]);
    });

    it("单个部件超过 10MB 时拒绝解压", () => {
        const zip = zipSync({
            "word/document.xml": documentXml,
            "word/media/huge.bin": new Uint8Array(11 * MB),
        });
        expect(() => unzipDocx(zip)).toThrow("INVALID_DOCX");
    });

    it("多个部件累计超过 30MB 时拒绝解压", () => {
        const zip = zipSync({
            "word/document.xml": documentXml,
            "word/media/a.bin": new Uint8Array(8 * MB),
            "word/media/b.bin": new Uint8Array(8 * MB),
            "word/media/c.bin": new Uint8Array(8 * MB),
            "word/media/d.bin": new Uint8Array(8 * MB),
        });
        expect(() => unzipDocx(zip)).toThrow("INVALID_DOCX");
    });

    it("损坏的 zip 仍归一化为 INVALID_DOCX", () => {
        expect(() => unzipDocx(encoder.encode("not a zip"))).toThrow("INVALID_DOCX");
    });
});
