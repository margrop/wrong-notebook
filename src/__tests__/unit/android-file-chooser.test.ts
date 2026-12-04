// @vitest-environment node
/**
 * 安卓文件选择器 MIME 过滤：试卷上传的 image/*,application/pdf,.pdf 与备份导入的 .json
 * 必须映射到对应 MIME；未知扩展名只跳过自身，不能把已识别的类型清空为全部文件。
 * Java 代码没有本地测试运行时，按实际源码断言关键分支。
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const fileChooser = readFileSync(
    join(process.cwd(), "packaging/android/app/src/main/java/com/margrop/wrongnotebook/FileChooserMode.java"),
    "utf8",
);

function methodBody(name: string): string {
    const start = fileChooser.indexOf(`static String[] ${name}(`);
    expect(start, `未找到 ${name}`).toBeGreaterThanOrEqual(0);
    const end = fileChooser.indexOf("\n    }", start);
    expect(end, `${name} 方法体不完整`).toBeGreaterThan(start);
    return fileChooser.slice(start, end);
}

describe("安卓文件选择器扩展名映射", () => {
    it("试卷 PDF 与备份 JSON 映射到对应 MIME", () => {
        const body = methodBody("fileMimeTypes");
        expect(body).toContain('type.equals(".pdf")');
        expect(body).toContain('mimes.add("application/pdf");');
        expect(body).toContain('type.equals(".json")');
        expect(body).toContain('mimes.add("application/json");');
    });

    it("常见图片与文档扩展名不再退化为 */*", () => {
        const body = methodBody("fileMimeTypes");
        expect(body).toContain('type.matches("\\\\.(jpe?g|jfif)")');
        expect(body).toContain('mimes.add("image/jpeg");');
        expect(body).toContain('type.matches("\\\\.(heic|heif)")');
        expect(body).toContain('type.equals(".docx")');
        expect(body).toContain('type.equals(".xlsx")');
        expect(body).toContain('type.equals(".pptx")');
        expect(body).toContain('type.equals(".svg")');
        expect(body).toContain('type.equals(".csv")');
    });

    it("未知扩展名只跳过自身，保留前面已识别的 MIME", () => {
        const body = methodBody("fileMimeTypes");
        const unknownBranch = body.slice(body.indexOf("} else {"));
        expect(unknownBranch).toContain("continue;");
        expect(unknownBranch).not.toContain("return new String[0];");
    });

    it("*/* 仍显示全部文件，接受图片时附带 HEIC/HEIF", () => {
        const body = methodBody("fileMimeTypes");
        expect(body).toContain('if (type.equals("*/*")) return new String[0];');
        expect(body).toContain("HEIF_MIME_TYPES");
    });
});
