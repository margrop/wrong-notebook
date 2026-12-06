// @vitest-environment node
import { describe, expect, it } from "vitest";
import { formatNotebookDisplayName, isSharedNotebook } from "@/lib/notebook-display";

describe("notebook-display", () => {
    it("正确识别共享错题本角色", () => {
        expect(isSharedNotebook({ role: "read" })).toBe(true);
        expect(isSharedNotebook({ role: "edit" })).toBe(true);
        expect(isSharedNotebook({ role: "owner" })).toBe(false);
        expect(isSharedNotebook({ role: undefined })).toBe(false);
        expect(isSharedNotebook({ role: null })).toBe(false);
    });

    it("自有错题本或未指定角色时原样返回 name，不附加所属人", () => {
        expect(formatNotebookDisplayName({ name: "数学", role: "owner", ownerName: "大宝" })).toBe("数学");
        expect(formatNotebookDisplayName({ name: "英语", ownerName: "大宝" })).toBe("英语");
        expect(formatNotebookDisplayName({ name: "物理" })).toBe("物理");
    });

    it("共享错题本存在 ownerName 时返回带所属人的展示名", () => {
        expect(formatNotebookDisplayName({ name: "数学", role: "read", ownerName: "大宝" })).toBe("数学 · 大宝");
        expect(formatNotebookDisplayName({ name: "数学", role: "edit", ownerName: " 二宝 " })).toBe("数学 · 二宝");
    });

    it("共享错题本缺少 ownerName 时回退原 name", () => {
        expect(formatNotebookDisplayName({ name: "数学", role: "read", ownerName: null })).toBe("数学");
        expect(formatNotebookDisplayName({ name: "数学", role: "edit", ownerName: undefined })).toBe("数学");
        expect(formatNotebookDisplayName({ name: "数学", role: "read", ownerName: "   " })).toBe("数学");
    });

    it("支持通过 sharedSuffix 自定义共享展示格式", () => {
        expect(
            formatNotebookDisplayName(
                { name: "数学", role: "read", ownerName: "大宝" },
                { sharedSuffix: "来自 {name}" }
            )
        ).toBe("数学 · 来自 大宝");
        expect(
            formatNotebookDisplayName(
                { name: "Math", role: "edit", ownerName: "Alice" },
                { sharedSuffix: "(shared)" }
            )
        ).toBe("Math · Alice (shared)");
    });
});
